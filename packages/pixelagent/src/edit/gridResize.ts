import type { StyleChange } from '@pixelagent/shared';
import { PA_OWN_SELECTOR } from '../annotate/pickElement';

export interface GridAxis {
  /** Resolved track sizes in pixels, implicit tracks included. */
  tracks: number[];
  gap: number;
  /** Where the first track begins, in viewport pixels. */
  origin: number;
  /** Index of the track the item starts on. */
  start: number;
  /** True when the item names the line it starts on, so auto-placement does not choose it. */
  pinned: boolean;
  span: number;
  /**
   * The widest span from where the item starts: to the last column, or to one
   * row past the last row the grid would have with this item one row tall.
   */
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

const LINE = /^\d+$/;

/**
 * The span of a placement made of `auto` and `span N`, or of a line number to
 * start on and one of those; null when it names an end line or an area, which
 * a new span would silently move.
 */
export function placedSpan(start: string, end = 'auto'): number | null {
  const pinned = LINE.test(start);
  if (!pinned && start !== 'auto' && end !== 'auto') return null;
  const value = pinned || start === 'auto' ? end : start;
  if (value === 'auto') return 1;
  const match = /^span (\d+)$/.exec(value);
  return match ? Number(match[1]) : null;
}

/** How many tracks, counted from the grid's edge, reach into the first `extent` pixels. */
export function tracksWithin(tracks: number[], gap: number, extent: number): number {
  let count = 0;
  let edge = 0;
  for (const size of tracks) {
    if (edge >= extent - 0.5) break;
    count += 1;
    edge += size + gap;
  }
  return count;
}

function px(value: string): number {
  return parseFloat(value) || 0;
}

function readAxis(item: Element, parent: Element, axis: 'column' | 'row'): GridAxis | null {
  const placement = getComputedStyle(item);
  const grid = getComputedStyle(parent);
  const from = placement.getPropertyValue(`grid-${axis}-start`);
  const span = placedSpan(from, placement.getPropertyValue(`grid-${axis}-end`));
  const pinned = LINE.test(from);
  const tracks = grid
    .getPropertyValue(`grid-template-${axis}s`)
    .split(' ')
    .filter((token) => /^[\d.]+px$/.test(token))
    .map(parseFloat);
  if (span === null || tracks.length === 0) return null;

  const gap = px(grid.getPropertyValue(`${axis}-gap`));
  const box = item.getBoundingClientRect();
  const outer = parent.getBoundingClientRect();
  // Note: assumes tracks start at the padding edge (LTR, justify/align-content start); read the writing direction and content alignment if RTL or centred grids matter.
  const origin =
    axis === 'column'
      ? outer.left + parent.clientLeft + px(grid.paddingLeft) - parent.scrollLeft
      : outer.top + parent.clientTop + px(grid.paddingTop) - parent.scrollTop;
  const start = trackAt(tracks, gap, (axis === 'column' ? box.left : box.top) - origin);
  if (axis === 'column') return { tracks, gap, origin, start, pinned, span, max: tracks.length - start };

  // Note: an item wide enough to push its siblings down raises this limit as it grows; measure the siblings before the first resize if that matters.
  const othersEnd = Math.max(
    0,
    ...Array.from(parent.children)
      .filter((child) => child !== item)
      .map((child) => child.getBoundingClientRect().bottom - origin)
  );
  const rows = Math.max(tracksWithin(tracks, gap, othersEnd), start + 1);
  return { tracks, gap, origin, start, pinned, span, max: Math.max(span, rows + 1 - start) };
}

/** Where `item` sits in its grid parent, or null when it is not a grid item placed by `auto` / `span N`, with or without a line to start on. */
export function readGridItem(item: Element): GridItem | null {
  const parent = item.parentElement;
  if (!parent || parent.closest(PA_OWN_SELECTOR)) return null;
  if (!['grid', 'inline-grid'].includes(getComputedStyle(parent).display)) return null;
  const column = readAxis(item, parent, 'column');
  const row = readAxis(item, parent, 'row');
  return column && row ? { column, row } : null;
}

/** A grid whose columns are several tracks of one size: made for items to span, not for aligning a row's parts. */
function hasEvenColumns({ column }: GridItem): boolean {
  return (
    column.tracks.length > 1 && column.tracks.every((size) => Math.abs(size - column.tracks[0]) < 1)
  );
}

const MIN_TILE_SIDE = 96;

/** A box drawn as a thing of its own: it has a fill, a border or a shadow. */
function hasSurface(element: Element): boolean {
  const style = getComputedStyle(element);
  return (
    style.backgroundImage !== 'none' ||
    !/^(transparent|rgba\(.*,\s*0\))$/.test(style.backgroundColor) ||
    parseFloat(style.borderTopWidth) > 0 ||
    style.boxShadow !== 'none'
  );
}

/**
 * An item of an uneven grid that is still a tile: the grid has several
 * columns and the item is a sizeable box with a surface. The parts of a row
 * lined up by a grid (an icon and its label, a title and its button) are
 * shorter than a tile or have no surface of their own.
 */
function isTile(element: Element, { column }: GridItem): boolean {
  const box = element.getBoundingClientRect();
  return (
    column.tracks.length > 1 &&
    box.width >= MIN_TILE_SIDE &&
    box.height >= MIN_TILE_SIDE &&
    hasSurface(element)
  );
}

/**
 * The grid item a resize on `selected` changes. A click on a tile lands on
 * its text or picture, often inside a small grid that only lines a row up,
 * so the nearest ancestor that is an item of an even-column grid, or a tile
 * of an uneven one, wins; without one, `selected` itself when it is a grid
 * item.
 */
// Note: a tile is told from a row's part by size and surface; a tall cell with its own fill inside a tile (a media card's body) would take the handle from the tile. Add a pick-parent step if that shows up.
export function gridItemOf(selected: Element): HTMLElement | null {
  for (
    let current: Element | null = selected;
    current && current !== document.body;
    current = current.parentElement
  ) {
    const item = readGridItem(current);
    if (item && (hasEvenColumns(item) || isTile(current, item))) return current as HTMLElement;
  }
  return readGridItem(selected) ? (selected as HTMLElement) : null;
}

const spanLayout = new WeakMap<Element, number>();

function columnCount(item: Element): number | undefined {
  return readGridItem(item)?.column.tracks.length;
}

/** Notes how many columns the item's grid has, before a span is chosen for that layout. */
export function rememberSpanLayout(item: Element): void {
  const columns = columnCount(item);
  if (columns !== undefined) spanLayout.set(item, columns);
}

/**
 * Draws the item's pending span only while its grid has the column count the
 * span was chosen for. In a layout with fewer columns the span would add empty
 * tracks and squeeze its siblings, so the preview steps aside until the layout
 * returns.
 */
// Note: an inline grid-column the page set itself is not put back while the preview steps aside; keep the prior inline value if a page places items that way.
export function fitSpanPreview(item: HTMLElement, changes: StyleChange[]): void {
  const spans = changes.filter((c) => c.property === 'grid-column' || c.property === 'grid-row');
  const columns = spanLayout.get(item);
  if (spans.length === 0 || columns === undefined) return;
  for (const change of spans) item.style.removeProperty(change.property);
  if (columnCount(item) !== columns) return;
  for (const change of spans) item.style.setProperty(change.property, change.newValue);
}
