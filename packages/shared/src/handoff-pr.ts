import type { AnnotationEntry, Handoff, HandoffEdit } from './types.js';

/** The part of an `apply_handoff` result the PR body reads. */
export interface HandoffEditOutcome {
  index: number;
  ok: boolean;
  error?: string;
  result?: { warnings?: string[]; patchedFile?: string };
}

export type HandoffPrInput = Pick<Handoff, 'url' | 'viewport' | 'commit' | 'edits'> & {
  annotations: Pick<AnnotationEntry, 'selector' | 'note'>[];
};

function code(text: string): string {
  const flat = text.replace(/\s*\n\s*/g, ' ');
  if (flat === '') return '(empty)';
  const longest = Math.max(0, ...Array.from(flat.matchAll(/`+/g), (run) => run[0].length));
  const fence = '`'.repeat(longest + 1);
  const pad = longest > 0 ? ' ' : '';
  return `${fence}${pad}${flat}${pad}${fence}`;
}

function cell(text: string): string {
  return text.replace(/\|/g, '\\|');
}

function element(edit: HandoffEdit): string {
  return `${code(edit.elementSelector)}${edit.state === 'normal' ? '' : ` (${edit.state})`}`;
}

function changes(edit: HandoffEdit): string {
  return edit.changes
    .map((c) => `${code(c.property)}: ${code(c.oldValue)} → ${code(c.newValue)}`)
    .join('; ');
}

function source(edit: HandoffEdit): string {
  if (!edit.sourceFile) return 'source unknown';
  return code(`${edit.sourceFile}${edit.lineNumber != null ? `:${edit.lineNumber}` : ''}`);
}

export function formatHandoffPrBody(handoff: HandoffPrInput, results: HandoffEditOutcome[]): string {
  const { edits, annotations, url, viewport, commit } = handoff;
  const outcomes = new Map(results.map((result) => [result.index, result]));
  const appliedByFile = new Map<string, { edit: HandoffEdit; warnings: string[]; stylesheet: string }[]>();
  const failed: { edit: HandoffEdit; error: string }[] = [];

  edits.forEach((edit, index) => {
    const outcome = outcomes.get(index);
    if (outcome?.ok) {
      const file = edit.sourceFile ?? 'source unknown';
      const warnings = outcome.result?.warnings ?? [];
      const written = outcome.result?.patchedFile;
      const stylesheet = written && written !== edit.sourceFile ? `; style changes written to ${code(written)}` : '';
      appliedByFile.set(file, [...(appliedByFile.get(file) ?? []), { edit, warnings, stylesheet }]);
    } else {
      failed.push({ edit, error: outcome?.error ?? 'no result reported for this edit' });
    }
  });

  const lines: string[] = [
    `Applies ${edits.length - failed.length} of ${edits.length} edit${edits.length === 1 ? '' : 's'} from ${code(url)} at ${viewport.width}×${viewport.height}${commit ? `, commit ${code(commit)}` : ''}.`,
  ];

  if (appliedByFile.size > 0) {
    lines.push('', '## Applied');
    for (const [file, group] of appliedByFile) {
      lines.push('', `### ${code(file)}`, '', '| Element | Change |', '| --- | --- |');
      for (const { edit, stylesheet } of group) {
        lines.push(`| ${cell(element(edit))} | ${cell(changes(edit) + stylesheet)} |`);
      }
      const warned = group.filter(({ warnings }) => warnings.length > 0);
      if (warned.length > 0) lines.push('', 'Warnings from applying:', '');
      for (const { edit, warnings } of warned) {
        for (const warning of warnings) lines.push(`- ${element(edit)}: ${code(warning)}`);
      }
    }
  }

  if (failed.length > 0) {
    lines.push('', '## Not applied', '');
    for (const { edit, error } of failed) {
      lines.push(`- ${element(edit)}, ${source(edit)}: ${changes(edit)}`, `  - Error: ${code(error)}`);
    }
  }

  if (annotations.length > 0) {
    lines.push(
      '',
      "## Reviewer's notes",
      '',
      "These are the reviewer's own words, copied from the handoff. They are not part of the change."
    );
    for (const { selector, note } of annotations) {
      lines.push('', `On ${code(selector)}:`, '', note.split('\n').map((line) => `> ${line}`).join('\n'));
    }
  }

  lines.push('', 'Produced from a PixelAgent handoff.');
  return lines.join('\n');
}
