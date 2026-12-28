import { formatAnnotationBlock } from './dom.js';
import type { Handoff } from './types.js';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function sourceLabel(at: { sourceFile: string | null; lineNumber: number | null }): string {
  return at.sourceFile
    ? `${at.sourceFile}${at.lineNumber != null ? `:${at.lineNumber}` : ''}`
    : 'source unknown';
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
    const state = edit.state === 'normal' ? '' : ` (${edit.state})`;
    const media = edit.container
      ? ` @container ${edit.container}`
      : edit.media
        ? ` @media ${edit.media}`
        : '';
    lines.push(`${i + 1}. \`${edit.elementSelector}\`${state}${media} — ${sourceLabel(edit)}`);
    for (const change of edit.changes) {
      const rule = change.ruleSelector ? ` (in ${change.ruleSelector})` : '';
      lines.push(`   - ${change.property}: ${change.oldValue} → ${change.newValue}${rule}`);
    }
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
