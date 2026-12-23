import { formatAnnotationBlock } from './dom.js';
import type { Handoff } from './types.js';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function formatHandoff(handoff: Handoff): string {
  const { edits, annotations, url, viewport, commit } = handoff;
  const lines: string[] = [
    `# PixelAgent handoff — ${plural(edits.length, 'edit')}, ${plural(annotations.length, 'note')}`,
    '',
    `${url} · ${viewport.width}×${viewport.height}${commit ? ` · commit ${commit}` : ''}`,
  ];

  if (edits.length > 0) lines.push('');
  edits.forEach((edit, i) => {
    const state = edit.state === 'normal' ? '' : ` (${edit.state})`;
    const source = edit.sourceFile
      ? `${edit.sourceFile}${edit.lineNumber != null ? `:${edit.lineNumber}` : ''}`
      : 'source unknown';
    lines.push(`${i + 1}. \`${edit.elementSelector}\`${state} — ${source}`);
    for (const change of edit.changes) {
      lines.push(`   - ${change.property}: ${change.oldValue} → ${change.newValue}`);
    }
  });

  if (annotations.length > 0) {
    lines.push('', '## Notes', '');
    lines.push(annotations.map((entry, i) => formatAnnotationBlock(entry, i + 1)).join('\n\n'));
  }

  lines.push('', '```json', JSON.stringify(handoff, null, 2), '```');
  return lines.join('\n');
}
