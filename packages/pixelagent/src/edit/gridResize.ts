import { PA_OWN_SELECTOR } from '../annotate/pickElement';

export interface GridAxis {
  /** Resolved track sizes in pixels, implicit tracks included. */
  tracks: number[];
  gap: number;
  /** Index of the track the item starts on. */
  start: number;
  span: number;
  /** The widest span that keeps the item inside the grid from where it starts. */
  max: number;
}

export interface GridItem {
  column: GridAxis;
  row: GridAxis;
}

function trackSize(tracks: number[], index: number): number {
  return tracks[Math.min(index, tracks.length - 1)];
}

/**
 * How many tracks, counted from `start`, come nearest to `size` pixels.
 * Tracks past the end of `tracks` repeat the last one, for rows a grid adds on demand.
 */
export function spanForSize(
  tracks: number[],
  gap: number,
  start: number,
  size: number,
  max: number
): number {
  let span = 1;
  let extent = trackSize(tracks, start);
  while (span < max) {
    const next = extent + gap + trackSize(tracks, start + span);
    if (next <= extent || Math.abs(next - size) >= Math.abs(extent - size)) break;
    extent = next;
    span += 1;
  }
  return span;
}

/** Index of the track whose leading edge is nearest `offset` pixels from the grid's edge. */
export function trackAt(tracks: number[], gap: number, offset: number): number {
  let best = 0;
  let bestDistance = Infinity;
  let edge = 0;
  tracks.forEach((size, index) => {
    const distance = Math.abs(edge - offset);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
    edge += size + gap;
  });
  return best;
}

/**
 * The span of a placement made only of `auto` and `span N`; null when it
 * names a line or an area, which a new span would silently move.
 */
export function placedSpan(start: string, end = 'auto'): number | null {
  if (start !== 'auto' && end !== 'auto') return null;
  const value = start === 'auto' ? end : start;
  if (value === 'auto') return 1;
  const match = /^span (\d+)$/.exec(value);
  return match ? Number(match[1]) : null;
}

function px(value: string): number {
  return parseFloat(value) || 0;
}

function readAxis(item: Element, parent: Element, axis: 'column' | 'row'): GridAxis | null {
  const placement = getComputedStyle(item);
  const grid = getComputedStyle(parent);
  const span = placedSpan(
    placement.getPropertyValue(`grid-${axis}-start`),
    placement.getPropertyValue(`grid-${axis}-end`)
  );
  const tracks = grid
    .getPropertyValue(`grid-template-${axis}s`)
    .split(' ')
    .filter((token) => /^[\d.]+px$/.test(token))
    .map(parseFloat);
  if (span === null || tracks.length === 0) return null;

  const gap = px(grid.getPropertyValue(`${axis}-gap`));
  const box = item.getBoundingClientRect();
  const outer = parent.getBoundingClientRect();
  // ponytail: assumes tracks start at the padding edge (LTR, justify/align-content start); read the writing direction and content alignment if RTL or centred grids matter.
  const offset =
    axis === 'column'
      ? box.left - outer.left - parent.clientLeft - px(grid.paddingLeft) + parent.scrollLeft
      : box.top - outer.top - parent.clientTop - px(grid.paddingTop) + parent.scrollTop;
  const start = trackAt(tracks, gap, offset);
  return { tracks, gap, start, span, max: axis === 'column' ? tracks.length - start : Infinity };
}

/** Where `item` sits in its grid parent, or null when it is not a grid item placed by `auto` / `span N`. */
export function readGridItem(item: Element): GridItem | null {
  const parent = item.parentElement;
  if (!parent || parent.closest(PA_OWN_SELECTOR)) return null;
  if (!['grid', 'inline-grid'].includes(getComputedStyle(parent).display)) return null;
  const column = readAxis(item, parent, 'column');
  const row = readAxis(item, parent, 'row');
  return column && row ? { column, row } : null;
}
