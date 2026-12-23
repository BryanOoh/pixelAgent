import { readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type {
  ApplyVisualDiffResult,
  Handoff,
  HandoffEdit,
  StyleChange,
} from '@pixelagent/shared';
import { applyVisualDiff, assertWithinProject, SIDECAR_FILENAME } from './tools.js';

export type HandoffEditResult =
  | { index: number; ok: true; result: ApplyVisualDiffResult }
  | { index: number; ok: false; error: string };

type Indexed = { index: number; edit: HandoffEdit };
type Outcome = { result: ApplyVisualDiffResult } | { error: string };

const TEXT_PROPERTIES = new Set(['textContent', 'text', 'value']);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function invalidReason(edit: HandoffEdit): string | null {
  if (!/^[a-z][a-z0-9-]*$/.test(edit.tagName)) return `tagName "${edit.tagName}"`;
  if (!/\.(tsx|jsx)$/.test(edit.sourceFile ?? '')) return `${edit.sourceFile} is not a .tsx or .jsx file`;
  for (const { property, newValue } of edit.changes) {
    if (TEXT_PROPERTIES.has(property)) continue;
    if (!/^-{0,2}[a-zA-Z][a-zA-Z0-9-]*$/.test(property)) return `property "${property}"`;
    if (/['`{}<>;\\\n]/.test(newValue)) return `value for ${property} holds characters that can write code`;
  }
  return null;
}

function writesStylesheet(edit: HandoffEdit): boolean {
  return edit.stylingSystem === 'css-modules' || edit.stylingSystem === 'global-css';
}

function sourceChanges(edit: HandoffEdit): StyleChange[] {
  return writesStylesheet(edit)
    ? edit.changes.filter((c) => TEXT_PROPERTIES.has(c.property))
    : edit.changes;
}

function stylesheetChanges(edit: HandoffEdit): StyleChange[] {
  return writesStylesheet(edit)
    ? edit.changes.filter((c) => !TEXT_PROPERTIES.has(c.property))
    : [];
}

function insertsSidecarImport(edit: HandoffEdit): boolean {
  return edit.stylingSystem === 'inline' && edit.state !== 'normal';
}

function lineOpensTag(line: string | undefined, tagName: string): boolean {
  const first = line?.match(/<([A-Za-z][\w.]*)/)?.[1];
  return first !== undefined && (first === tagName || /^[A-Z]/.test(first));
}

async function readLines(filePath: string): Promise<string[]> {
  return (await readFile(filePath, 'utf-8')).split('\n');
}

async function readIfPresent(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, 'utf-8');
  } catch {
    return null;
  }
}

async function applyPart(
  projectRoot: string,
  edit: HandoffEdit,
  changes: StyleChange[],
  lineNumber: number
): Promise<ApplyVisualDiffResult> {
  const result = await applyVisualDiff(projectRoot, { ...edit, changes, lineNumber });
  if (!result.success) {
    throw new Error(
      `PATCH_CONFLICT: nothing patched for ${edit.elementSelector}${
        result.warnings?.length ? ` (${result.warnings.join('; ')})` : ''
      }`
    );
  }
  return result;
}

export async function applyHandoff(
  projectRoot: string,
  handoff: Pick<Handoff, 'edits'>
): Promise<{ results: HandoffEditResult[] }> {
  const results: HandoffEditResult[] = [];
  const fail = (index: number, error: string) => {
    results[index] = { index, ok: false, error };
  };
  const byFile = new Map<string, Indexed[]>();

  handoff.edits.forEach((edit, index) => {
    if (!edit.sourceFile || edit.lineNumber == null) {
      fail(index, `SOURCE_NOT_FOUND: no source location for ${edit.elementSelector}`);
      return;
    }
    const invalid = invalidReason(edit);
    if (invalid) {
      fail(index, `INVALID_EDIT: ${invalid}`);
      return;
    }
    let filePath: string;
    try {
      filePath = assertWithinProject(projectRoot, edit.sourceFile);
    } catch (error) {
      fail(index, errorMessage(error));
      return;
    }
    byFile.set(filePath, [...(byFile.get(filePath) ?? []), { index, edit }]);
  });

  for (const [filePath, group] of byFile) {
    const sourceFile = group[0].edit.sourceFile!;
    const original = await readIfPresent(filePath);
    if (original === null) {
      for (const { index } of group) fail(index, `SOURCE_NOT_FOUND: cannot read ${sourceFile}`);
      continue;
    }

    const originalLines = original.split('\n');
    const mismatched = new Set(
      group
        .filter(({ edit }) => !lineOpensTag(originalLines[edit.lineNumber! - 1], edit.tagName))
        .map(({ index }) => index)
    );
    if (mismatched.size > 0) {
      for (const { index, edit } of group) {
        fail(
          index,
          mismatched.has(index)
            ? `PATCH_CONFLICT: line ${edit.lineNumber} of ${sourceFile} does not open <${edit.tagName}>`
            : `PATCH_CONFLICT: not applied, another edit in ${sourceFile} failed`
        );
      }
      continue;
    }

    const stylesheet = new Map<number, Outcome>();
    for (const { index, edit } of group) {
      const changes = stylesheetChanges(edit);
      if (changes.length === 0) continue;
      try {
        stylesheet.set(index, {
          result: await applyPart(projectRoot, edit, changes, edit.lineNumber!),
        });
      } catch (error) {
        stylesheet.set(index, { error: errorMessage(error) });
      }
    }

    const withSource = group.filter(({ edit }) => sourceChanges(edit).length > 0);
    const bottomFirst = (a: Indexed, b: Indexed) => b.edit.lineNumber! - a.edit.lineNumber!;
    const body = withSource.filter(({ edit }) => !insertsSidecarImport(edit)).sort(bottomFirst);
    const importing = withSource.filter(({ edit }) => insertsSidecarImport(edit)).sort(bottomFirst);

    const sidecarPath = join(dirname(filePath), SIDECAR_FILENAME);
    const originalSidecar = await readIfPresent(sidecarPath);
    const source = new Map<number, Outcome>();
    let failed: { index: number; error: string } | null = null;

    // ponytail: bottom-first keeps body edits off each other's lines; only sidecar imports shift lines above, so only they carry an offset. Patch from one in-memory copy if a third kind of insertion appears.
    let offset = 0;
    for (const { index, edit } of [...body, ...importing]) {
      const lineNumber = edit.lineNumber! + offset;
      try {
        const before = await readLines(filePath);
        if (!lineOpensTag(before[lineNumber - 1], edit.tagName)) {
          throw new Error(
            `PATCH_CONFLICT: line ${lineNumber} of ${sourceFile} no longer opens <${edit.tagName}>`
          );
        }
        const result = await applyPart(projectRoot, edit, sourceChanges(edit), lineNumber);
        if (insertsSidecarImport(edit)) {
          offset += (await readLines(filePath)).length - before.length;
        }
        source.set(index, { result });
      } catch (error) {
        failed = { index, error: errorMessage(error) };
        break;
      }
    }

    if (failed) {
      await writeFile(filePath, original, 'utf-8');
      if (originalSidecar === null) await rm(sidecarPath, { force: true });
      else await writeFile(sidecarPath, originalSidecar, 'utf-8');
      for (const { index } of withSource) {
        source.set(index, {
          error:
            index === failed.index
              ? failed.error
              : `PATCH_CONFLICT: not applied, another edit in ${sourceFile} failed`,
        });
      }
    }

    for (const { index } of group) {
      const parts = [source.get(index), stylesheet.get(index)].filter(
        (part): part is Outcome => part !== undefined
      );
      const error = parts.find((part): part is { error: string } => 'error' in part);
      if (error) {
        fail(index, error.error);
        continue;
      }
      const applied = parts as { result: ApplyVisualDiffResult }[];
      const warnings = applied.flatMap((part) => part.result.warnings ?? []);
      const sidecarFiles = applied.flatMap((part) => part.result.sidecarFiles ?? []);
      results[index] = {
        index,
        ok: true,
        result: {
          ...applied[applied.length - 1].result,
          warnings: warnings.length > 0 ? warnings : undefined,
          sidecarFiles: sidecarFiles.length > 0 ? sidecarFiles : undefined,
        },
      };
    }
  }

  return { results };
}
