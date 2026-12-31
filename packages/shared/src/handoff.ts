import { formatAnnotationBlock } from './dom.js';
import type { ApplyPayload, Handoff, UnwrittenEdit } from './types.js';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function sourceLabel(at: Pick<ApplyPayload, 'sourceFile' | 'lineNumber' | 'madeAt'>): string {
  return at.sourceFile
    ? `${at.sourceFile}${at.lineNumber != null ? `:${at.lineNumber}` : ''}`
    : (at.madeAt ?? 'source unknown');
}

function editHeading(edit: Omit<ApplyPayload, 'changes'>, index: number): string {
  const state = edit.state === 'normal' ? '' : ` (${edit.state})`;
  const media = edit.container
    ? ` @container ${edit.container}`
    : edit.media
      ? ` @media ${edit.media}`
      : '';
  return `${index + 1}. \`${edit.elementSelector}\`${state}${media} — ${sourceLabel(edit)}`;
}

function changeLine(change: ApplyPayload['changes'][number]): string {
  const rule = change.ruleSelector ? ` (in ${change.ruleSelector})` : '';
  return `   - ${change.property}: ${change.oldValue} → ${change.newValue}${rule}`;
}

export function formatUnwritten(edits: UnwrittenEdit[]): string {
  const count = edits.reduce((sum, edit) => sum + edit.changes.length, 0);
  const lines = [
    `# PixelAgent — ${plural(count, 'change')} not written to source`,
    '',
    'Make these changes in the source.',
    '',
  ];
  edits.forEach((edit, i) => {
    lines.push(editHeading(edit, i));
    for (const change of edit.changes) {
      lines.push(changeLine(change), `     Not written: ${change.reason}`);
    }
  });
  return lines.join('\n');
}

export function formatHandoff(handoff: Handoff): string {
  const { edits, annotations, url, viewport, commit } = handoff;
  const reorders = handoff.reorders ?? [];
  const counts = [
    plural(edits.length, 'edit'),
    ...(reorders.length > 0 ? [plural(reorders.length, 'reorder')] : []),
    plural(annotations.length, 'note'),
  ];
  const lines: string[] = [
    `# PixelAgent handoff — ${counts.join(', ')}`,
    '',
    `${url} · ${viewport.width}×${viewport.height}${commit ? ` · commit ${commit}` : ''}`,
  ];

  if (edits.length > 0) lines.push('');
  edits.forEach((edit, i) => {
    lines.push(editHeading(edit, i), ...edit.changes.map(changeLine));
  });

  for (const reorder of reorders) {
    lines.push('', `Reorder \`${reorder.parentSelector}\` — ${sourceLabel(reorder)}`);
    [...reorder.items]
      .sort((a, b) => a.newIndex - b.newIndex)
      .forEach((item) => {
        const was = item.index === item.newIndex ? '' : ` (was ${item.index + 1})`;
        lines.push(`   ${item.newIndex + 1}. ${item.label}${was}`);
      });
    if (reorder.sharedSource) {
      lines.push(
        `   Every item comes from one source line (${sourceLabel(reorder.items[0])}), so the order is probably set by data.`
      );
    }
  }

  if (annotations.length > 0) {
    lines.push('', '## Notes', '');
    lines.push(annotations.map((entry, i) => formatAnnotationBlock(entry, i + 1)).join('\n\n'));
  }

  lines.push('', '```json', JSON.stringify(handoff, null, 2), '```');
  return lines.join('\n');
}
