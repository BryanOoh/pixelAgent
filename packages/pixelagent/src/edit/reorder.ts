import type { HandoffReorder } from '@pixelagent/shared';
import {
  getCssSelector,
  getSourceTagName,
  PIXELAGENT_SOURCE_ATTR,
  readReactSource,
} from '@pixelagent/shared';
import { PA_OWN_SELECTOR } from '../annotate/pickElement';

const REORDERABLE_DISPLAYS = new Set(['flex', 'inline-flex', 'grid', 'inline-grid']);
const BLOCK_DISPLAYS = new Set(['block', 'flow-root']);
const LABEL_MAX = 40;

/**
 * A component that draws its items itself (canvas, WebGL) puts their names on
 * its root element as a JSON array in this attribute, in source order.
 */
export const ITEMS_ATTR = 'data-pa-items';
/** Asks an items host which drawn position is under a point; the host sets `detail.index`. */
export const HIT_EVENT = 'pixelagent:hit';
/** Tells an items host to draw `detail.order`: source indexes in the order to show them. */
export const REORDER_EVENT = 'pixelagent:reorder';
/** Asks an items host where its items are; the host sets `detail.rects`, one viewport rect per drawn position. */
export const RECTS_EVENT = 'pixelagent:rects';
/** Asks an items host to scroll its items by `detail.dx` pixels, sent every frame while an item is held at a side edge. */
export const SCROLL_EVENT = 'pixelagent:scroll';

const EDGE_ZONE = 80;

export interface PendingReorder {
  parent: Element;
  /** The parent's children in the order they showed before the first drag. */
  children: HTMLElement[];
  /** Each child's inline `order` before the first drag, restored on reset. */
  previous: string[];
  /** `order[position]` is the index in `children` of the item now shown there. */
  order: number[];
  /** Item names when `parent` is an items host that draws them itself; `children` is then empty. */
  labels?: string[];
  /** True when the preview moves `children` in the DOM: in block flow CSS `order` does nothing. */
  movesNodes?: boolean;
}

/**
 * Shows the children in their original order without forgetting the pending
 * one; the returned function puts the pending order back. An items host that
 * draws its own items has no children to move and is left as it is.
 */
export function peekReorder(reorder: PendingReorder): () => void {
  const { parent, children, previous } = reorder;
  if (reorder.movesNodes) {
    const now = Array.from(parent.children);
    parent.append(...children);
    return () => parent.append(...now);
  }
  const now = children.map((child) => child.style.order);
  children.forEach((child, index) => {
    child.style.order = previous[index];
  });
  return () =>
    children.forEach((child, index) => {
      child.style.order = now[index];
    });
}

export function moveItem(order: number[], from: number, to: number): number[] {
  const next = [...order];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export function isIdentity(order: number[]): boolean {
  return order.every((value, position) => value === position);
}

export function nearestSlot(
  point: { x: number; y: number },
  slots: Array<{ x: number; y: number }>
): number {
  let best = 0;
  let bestDistance = Infinity;
  slots.forEach((slot, index) => {
    const distance = (slot.x - point.x) ** 2 + (slot.y - point.y) ** 2;
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  });
  return best;
}

/**
 * How hard a drag at `x` pulls on a side edge: -1 is full speed left, 1 full
 * speed right. An item grabbed inside the edge zone pulls only once it is
 * moved further out than `startX`.
 */
export function edgePull(x: number, startX: number, left: number, right: number): number {
  const past =
    Math.max(0, x - Math.max(right - EDGE_ZONE, startX)) -
    Math.max(0, Math.min(left + EDGE_ZONE, startX) - x);
  return Math.max(-1, Math.min(1, past / EDGE_ZONE));
}

function siblingsOf(parent: Element): HTMLElement[] {
  return Array.from(parent.children).filter(
    (child): child is HTMLElement => !child.matches(PA_OWN_SELECTOR)
  );
}

/**
 * The element a drag on `selected` moves: the nearest of `selected` and its
 * ancestors that sits in a flex or grid parent next to at least one sibling.
 * A click on a carousel photo selects the `img`, not the flex item around it.
 * Null when nothing up to `document.body` qualifies.
 */
export function reorderTarget(selected: Element): HTMLElement | null {
  for (
    let current = selected;
    current !== document.body && current.parentElement;
    current = current.parentElement
  ) {
    const parent = current.parentElement;
    if (parent.closest(PA_OWN_SELECTOR)) return null;
    if (
      siblingsOf(parent).length >= 2 &&
      REORDERABLE_DISPLAYS.has(getComputedStyle(parent).display)
    ) {
      return current as HTMLElement;
    }
  }
  return null;
}

/**
 * `selected` when it can move among its siblings as a block of source: its
 * parent lays out in block flow, and the parent's child nodes are all elements
 * written in the parent's file, each on a source line of its own.
 */
export function blockMoveTarget(selected: Element): HTMLElement | null {
  const parent = selected.parentElement;
  if (
    !parent ||
    selected.closest(PA_OWN_SELECTOR) ||
    !parent.hasAttribute(PIXELAGENT_SOURCE_ATTR) ||
    !BLOCK_DISPLAYS.has(getComputedStyle(parent).display)
  ) {
    return null;
  }
  const { sourceFile } = readReactSource(parent);
  const nodes = Array.from(parent.childNodes).filter(
    (node) => !(node instanceof Text && node.data.trim() === '') && !(node instanceof Comment)
  );
  const lines = nodes.map((node) => {
    if (!(node instanceof HTMLElement) || !node.hasAttribute(PIXELAGENT_SOURCE_ATTR)) return null;
    const source = readReactSource(node);
    return source.sourceFile === sourceFile ? source.lineNumber : null;
  });
  return nodes.length >= 2 && !lines.includes(null) && new Set(lines).size === lines.length
    ? (selected as HTMLElement)
    : null;
}

function readItems(host: Element): string[] | null {
  try {
    const labels: unknown = JSON.parse(host.getAttribute(ITEMS_ATTR) ?? '');
    return Array.isArray(labels) && labels.length >= 2 ? labels.map(String) : null;
  } catch {
    return null;
  }
}

/** The nearest of `selected` and its ancestors that names at least two self-drawn items. */
export function itemsHost(selected: Element): HTMLElement | null {
  const host = selected.closest<HTMLElement>(`[${ITEMS_ATTR}]`);
  return host && !host.closest(PA_OWN_SELECTOR) && readItems(host) ? host : null;
}

export interface ItemRect {
  left: number;
  top: number;
  width: number;
  height: number;
  /** The item's outline in viewport pixels, when it is not the box itself. */
  points?: Array<[number, number]>;
}

function isPoint(point: unknown): point is [number, number] {
  return Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
}

/** The viewport y where an item's top edge is at x, never above its box. */
export function topEdgeAt({ top, points = [] }: ItemRect, x: number): number {
  const crossings = points.flatMap(([x1, y1], index) => {
    const [x2, y2] = points[(index + 1) % points.length];
    if (x1 === x2 || x < Math.min(x1, x2) || x > Math.max(x1, x2)) return [];
    return [y1 + ((x - x1) / (x2 - x1)) * (y2 - y1)];
  });
  return crossings.length > 0 ? Math.max(top, Math.min(...crossings)) : top;
}

/** The drawn position under a viewport point, or null when the host reports none. */
export function hitItem(reorder: PendingReorder, x: number, y: number): number | null {
  const detail: { x: number; y: number; index: unknown } = { x, y, index: null };
  reorder.parent.dispatchEvent(new CustomEvent(HIT_EVENT, { detail }));
  const { index } = detail;
  return typeof index === 'number' &&
    Number.isInteger(index) &&
    index >= 0 &&
    index < reorder.order.length
    ? index
    : null;
}

/**
 * Where the host draws each item right now, by drawn position; null for an
 * item that is out of view, and null overall when the host does not say.
 */
export function itemRects(host: Element): Array<ItemRect | null> | null {
  const detail: { rects?: unknown } = {};
  host.dispatchEvent(new CustomEvent(RECTS_EVENT, { detail }));
  const { rects } = detail;
  if (!Array.isArray(rects) || rects.length !== readItems(host)?.length) return null;
  return rects.map((rect: Partial<ItemRect> | null) => {
    const { left, top, width, height, points } = rect ?? {};
    if (![left, top, width, height].every(Number.isFinite)) return null;
    const box = { left, top, width, height } as ItemRect;
    return Array.isArray(points) && points.length > 2 && points.every(isPoint)
      ? { ...box, points }
      : box;
  });
}

export function scrollItems(host: Element, dx: number): void {
  host.dispatchEvent(new CustomEvent(SCROLL_EVENT, { detail: { dx } }));
}

export function startItemReorder(host: Element): PendingReorder {
  const labels = readItems(host) ?? [];
  return { parent: host, children: [], previous: [], order: labels.map((_, index) => index), labels };
}

export function startReorder(parent: Element): PendingReorder {
  const children = siblingsOf(parent)
    .map((element, index) => ({
      element,
      index,
      order: Number(getComputedStyle(element).order) || 0,
    }))
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .map(({ element }) => element);
  return {
    parent,
    children,
    previous: children.map((child) => child.style.order),
    order: children.map((_, index) => index),
  };
}

export function startBlockReorder(parent: Element): PendingReorder {
  const children = Array.from(parent.children) as HTMLElement[];
  return { parent, children, previous: [], order: children.map((_, index) => index), movesNodes: true };
}

/** Puts the children that are still in the parent into `order`, touching only the ones out of place. */
function placeNodes({ parent, children }: PendingReorder, order: number[]): void {
  let next: Node | null = null;
  for (const index of [...order].reverse()) {
    const child = children[index];
    if (child.parentNode !== parent) continue;
    if (child.nextElementSibling !== next) parent.insertBefore(child, next);
    next = child;
  }
}

/** True when the page re-rendered the row with different elements since the drag. */
export function isStale(reorder: PendingReorder): boolean {
  if (reorder.labels) {
    return JSON.stringify(readItems(reorder.parent)) !== JSON.stringify(reorder.labels);
  }
  const now = siblingsOf(reorder.parent);
  return (
    now.length !== reorder.children.length ||
    reorder.children.some((child) => !now.includes(child))
  );
}

function drawOrder(host: Element, order: number[]): void {
  host.dispatchEvent(new CustomEvent(REORDER_EVENT, { detail: { order } }));
}

export function applyOrder(reorder: PendingReorder): void {
  if (reorder.labels) return drawOrder(reorder.parent, reorder.order);
  if (reorder.movesNodes) return placeNodes(reorder, reorder.order);
  reorder.order.forEach((childIndex, position) => {
    reorder.children[childIndex].style.order = String(position);
  });
}

export function restoreOrder(reorder: PendingReorder): void {
  if (reorder.labels) return drawOrder(reorder.parent, reorder.labels.map((_, index) => index));
  if (reorder.movesNodes) return placeNodes(reorder, reorder.children.map((_, index) => index));
  reorder.children.forEach((child, index) => {
    child.style.order = reorder.previous[index];
    if (child.getAttribute('style') === '') child.removeAttribute('style');
  });
}

export function itemLabel(element: Element): string {
  const images = element.matches('img') ? [element] : Array.from(element.querySelectorAll('img'));
  if (images.length === 1) {
    const alt = images[0].getAttribute('alt')?.trim();
    if (alt) return alt.slice(0, LABEL_MAX);
    const src = images[0].getAttribute('src') ?? '';
    if (src && !/^(data|blob):/i.test(src)) {
      const fileName = src.split(/[?#]/)[0].split('/').filter(Boolean).pop();
      if (fileName) return fileName.slice(0, LABEL_MAX);
    }
  }
  const text = ((element as HTMLElement).innerText ?? element.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? text.slice(0, LABEL_MAX).trim() : getCssSelector(element);
}

export function describeReorder(reorder: PendingReorder): HandoffReorder {
  const parentSource = readReactSource(reorder.parent);
  const sources = reorder.labels
    ? reorder.labels.map((label) => ({ label: label.slice(0, LABEL_MAX), source: parentSource }))
    : reorder.children.map((child) => ({ label: itemLabel(child), source: readReactSource(child) }));
  const items = sources.map(({ label, source }, index) => ({
    index,
    newIndex: reorder.order.indexOf(index),
    label,
    sourceFile: source.sourceFile,
    lineNumber: source.lineNumber,
  }));
  return {
    parentSelector: getCssSelector(reorder.parent),
    tagName: getSourceTagName(reorder.parent),
    sourceFile: parentSource.sourceFile,
    lineNumber: parentSource.lineNumber,
    sharedSource:
      items[0].sourceFile !== null &&
      items.every(
        (item) =>
          item.sourceFile === items[0].sourceFile && item.lineNumber === items[0].lineNumber
      ),
    items,
  };
}
