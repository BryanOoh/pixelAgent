export type MotionKind = 'transition' | 'animation';
export type MotionField = 'duration' | 'delay' | 'timing-function';

export interface MotionRow {
  kind: MotionKind;
  index: number;
  name: string;
  duration: string;
  delay: string;
  easing: string;
}

export const MOTION_PROPERTIES = [
  'transition-duration',
  'transition-delay',
  'transition-timing-function',
  'animation-duration',
  'animation-delay',
  'animation-timing-function',
] as const;

export const EASING_PRESETS = ['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out'];

export function isMotionProperty(property: string): boolean {
  return (MOTION_PROPERTIES as readonly string[]).includes(property);
}

/** A CSS time (`0.15s`, `200ms`) in milliseconds. */
export function parseTime(value: string): number | null {
  const match = value.trim().match(/^(-?\d*\.?\d+)(ms|s)$/i);
  if (!match) return null;
  const n = parseFloat(match[1]);
  return match[2].toLowerCase() === 's' ? Math.round(n * 1000) : n;
}

export function formatTime(ms: number): string {
  return `${Math.round(ms)}ms`;
}

/** Split a comma list, leaving commas inside `cubic-bezier(…)` / `steps(…)` alone. */
export function splitList(value: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of value) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      items.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) items.push(current.trim());
  return items;
}

function toMs(value: string): string {
  const ms = parseTime(value);
  return ms === null ? value : formatTime(ms);
}

function rowsOf(kind: MotionKind, values: Record<string, string>): MotionRow[] {
  const names = splitList(values[kind === 'transition' ? 'transition-property' : 'animation-name'] ?? '');
  const list = (field: MotionField, fallback: string) => {
    const items = splitList(values[`${kind}-${field}`] ?? '');
    return items.length > 0 ? items : [fallback];
  };
  const durations = list('duration', '0s');
  const delays = list('delay', '0s');
  const easings = list('timing-function', 'ease');
  return names.map((name, index) => ({
    kind,
    index,
    name,
    duration: toMs(durations[index % durations.length]),
    delay: toMs(delays[index % delays.length]),
    easing: easings[index % easings.length],
  }));
}

/** One row per transition property that takes time and per named animation, from computed longhands. */
export function readMotionRows(values: Record<string, string>): MotionRow[] {
  return [
    ...rowsOf('transition', values).filter(
      (row) => (parseTime(row.duration) ?? 0) > 0 || (parseTime(row.delay) ?? 0) > 0
    ),
    ...rowsOf('animation', values).filter((row) => row.name !== 'none'),
  ];
}

/** The `{kind}-{field}` list with entry `index` replaced, one entry per row. */
export function withRowValue(
  values: Record<string, string>,
  kind: MotionKind,
  index: number,
  field: MotionField,
  value: string
): string {
  const key = field === 'timing-function' ? 'easing' : field;
  return rowsOf(kind, values)
    .map((row) => (row.index === index ? value : row[key]))
    .join(', ');
}
