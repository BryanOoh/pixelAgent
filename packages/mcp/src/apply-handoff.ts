import { readFile } from 'node:fs/promises';
import type { ApplyVisualDiffResult, Handoff, HandoffEdit } from '@pixelagent/shared';
import { escapeRegex } from './css-rule-utils.js';
import { applyVisualDiff, assertWithinProject } from './tools.js';

export type HandoffEditResult =
  | { index: number; ok: true; result: ApplyVisualDiffResult }
  | { index: number; ok: false; error: string };

type Indexed = { index: number; edit: HandoffEdit };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function insertsSidecarImport(edit: HandoffEdit): boolean {
  return edit.stylingSystem === 'inline' && edit.state !== 'normal';
}

function lineOpensTag(line: string | undefined, tagName: string): boolean {
  if (line === undefined) return false;
  return new RegExp(`<${escapeRegex(tagName)}\\b`).test(line) || /<[A-Z]/.test(line);
}

async function countLines(filePath: string): Promise<number> {
  return (await readFile(filePath, 'utf-8')).split('\n').length;
}

export async function applyHandoff(
  projectRoot: string,
  handoff: Pick<Handoff, 'edits'>
): Promise<{ results: HandoffEditResult[] }> {
  const results: HandoffEditResult[] = [];
  const byFile = new Map<string, Indexed[]>();

  handoff.edits.forEach((edit, index) => {
    if (!edit.sourceFile || edit.lineNumber == null) {
      results[index] = {
        index,
        ok: false,
        error: `SOURCE_NOT_FOUND: no source location for ${edit.elementSelector}`,
      };
      return;
    }
    const group = byFile.get(edit.sourceFile) ?? [];
    group.push({ index, edit });
    byFile.set(edit.sourceFile, group);
  });

  for (const [sourceFile, group] of byFile) {
    const failGroup = (reasonFor: (item: Indexed) => string) => {
      for (const item of group) {
        results[item.index] = { index: item.index, ok: false, error: reasonFor(item) };
      }
    };

    let filePath: string;
    let lines: string[];
    try {
      filePath = assertWithinProject(projectRoot, sourceFile);
      lines = (await readFile(filePath, 'utf-8')).split('\n');
    } catch (error) {
      failGroup(() => errorMessage(error));
      continue;
    }

    const mismatched = new Set(
      group
        .filter(({ edit }) => !lineOpensTag(lines[edit.lineNumber! - 1], edit.tagName))
        .map(({ index }) => index)
    );
    if (mismatched.size > 0) {
      failGroup(({ index, edit }) =>
        mismatched.has(index)
          ? `PATCH_CONFLICT: line ${edit.lineNumber} of ${sourceFile} does not open <${edit.tagName}>`
          : `PATCH_CONFLICT: not applied, another edit in ${sourceFile} failed`
      );
      continue;
    }

    const ordered = [
      ...group.filter(({ edit }) => !insertsSidecarImport(edit)),
      ...group.filter(({ edit }) => insertsSidecarImport(edit)),
    ];

    // ponytail: assumes inserted lines land above every remaining edit (true for sidecar imports); patch from one in-memory copy if another insertion kind appears
    let offset = 0;
    for (const { index, edit } of ordered) {
      try {
        const before = await countLines(filePath);
        const result = await applyVisualDiff(projectRoot, {
          ...edit,
          lineNumber: edit.lineNumber! + offset,
        });
        offset += (await countLines(filePath)) - before;
        results[index] = { index, ok: true, result };
      } catch (error) {
        results[index] = { index, ok: false, error: errorMessage(error) };
      }
    }
  }

  return { results };
}
