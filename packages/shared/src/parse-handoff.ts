import type { Handoff } from './types.js';

function isEdit(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const edit = value as Record<string, unknown>;
  return (
    typeof edit.elementSelector === 'string' &&
    typeof edit.state === 'string' &&
    Array.isArray(edit.changes) &&
    edit.changes.every(
      (change) =>
        typeof change === 'object' &&
        change !== null &&
        typeof change.property === 'string' &&
        typeof change.newValue === 'string'
    )
  );
}

/**
 * Reads the bundle back out of Copy handoff text: the last line that is
 * exactly ```json up to the last line that is exactly ```. Fences inside the
 * JSON sit in escaped strings, never on a line of their own, so a note with
 * its own code fence cannot move either end. Returns null for anything that
 * is not a handoff.
 */
export function parseHandoff(text: string): Handoff | null {
  const lines = text.split(/\r?\n/).map((line) => line.trimEnd());
  const end = lines.lastIndexOf('```');
  const start = lines.lastIndexOf('```json', end);
  if (start === -1 || end <= start) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(lines.slice(start + 1, end).join('\n'));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const candidate = parsed as Record<string, unknown>;
  if (candidate.kind !== 'pixelagent-handoff') return null;
  if (!Array.isArray(candidate.edits) || !candidate.edits.every(isEdit)) return null;
  return parsed as Handoff;
}
