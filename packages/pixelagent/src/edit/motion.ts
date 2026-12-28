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

const EASING_KEYWORD_POINTS: Record<string, [number, number, number, number]> = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
};

/** Control points (x1, y1, x2, y2) of a keyword or `cubic-bezier()` easing; null for `steps()`, `linear()` and anything else. */
export function easingPoints(easing: string): [number, number, number, number] | null {
  const keyword = EASING_KEYWORD_POINTS[easing.trim()];
  if (keyword) return keyword;
  const match = easing.trim().match(/^cubic-bezier\(([^)]+)\)$/);
  const points = match ? match[1].split(',').map(Number) : [];
  return points.length === 4 && points.every(Number.isFinite)
    ? (points as [number, number, number, number])
    : null;
}

export function formatEasing(points: [number, number, number, number]): string {
  const [x1, y1, x2, y2] = points.map((n) => Math.round(n * 100) / 100 + 0);
  const inside = (x: number) => Math.min(1, Math.max(0, x));
  return `cubic-bezier(${inside(x1)}, ${y1}, ${inside(x2)}, ${y2})`;
}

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
  const rounded = Math.round(ms);
  return Math.abs(rounded) >= 1000 ? `${rounded / 1000}s` : `${rounded}ms`;
}

/** A time for reading, not for CSS: under a second as `ms`, from a second up as `s` to one decimal. */
export function formatDuration(ms: number): string {
  return ms >= 1000 ? `${Math.round(ms / 100) / 10}s` : `${Math.round(ms)}ms`;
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

/** A comma list of times played `factor` times faster: each time divided by it. */
export function scaleTimes(list: string, factor: number): string {
  return splitList(list)
    .map((time) => formatTime((parseTime(time) ?? 0) / factor))
    .join(', ');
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

const NEARBY_SCAN_LIMIT = 400;
const NEARBY_SHOWN = 4;

function hasMotion(el: Element): boolean {
  const style = getComputedStyle(el);
  const values = Object.fromEntries(
    ['transition-property', 'animation-name', ...MOTION_PROPERTIES].map((property) => [
      property,
      style.getPropertyValue(property),
    ])
  );
  return readMotionRows(values).length > 0;
}

/**
 * Elements around one with no motion of its own that do have some: what it
 * contains, its nearest ancestor, then what its parent contains, one per tag
 * and class.
 */
export function findNearbyMotion(element: Element): Array<{ element: Element; label: string }> {
  const parent = element.parentElement;
  const scan = (root: Element) =>
    Array.from(root.querySelectorAll('*'))
      // Note: first 400 elements only; widen or index if deep trees miss motion.
      .slice(0, NEARBY_SCAN_LIMIT)
      .filter((el) => el !== element && !el.closest('[data-pixelagent-toolbar-portal]') && hasMotion(el));
  const candidates = scan(element);
  for (let el = parent; el && el !== document.body; el = el.parentElement) {
    if (hasMotion(el)) {
      candidates.push(el);
      break;
    }
  }
  if (parent && parent !== document.body) candidates.push(...scan(parent));
  const found = new Map<string, Element>();
  for (const el of candidates) {
    const label = el.tagName.toLowerCase() + (el.classList[0] ? `.${el.classList[0]}` : '');
    if (!found.has(label)) found.set(label, el);
  }
  return Array.from(found, ([label, el]) => ({ element: el, label })).slice(0, NEARBY_SHOWN);
}
