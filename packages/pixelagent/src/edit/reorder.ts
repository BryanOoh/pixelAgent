import type { HandoffReorder } from '@pixelagent/shared';
import { getCssSelector, getSourceTagName, readReactSource } from '@pixelagent/shared';
import { PA_OWN_SELECTOR } from '../annotate/pickElement';

const REORDERABLE_DISPLAYS = new Set(['flex', 'inline-flex', 'grid', 'inline-grid']);
const LABEL_MAX = 40;

export interface PendingReorder {
  parent: Element;
  /** The parent's children in the order they showed before the first drag. */
  children: HTMLElement[];
  /** Each child's inline `order` before the first drag, restored on reset. */
  previous: string[];
  /** `order[position]` is the index in `children` of the item now shown there. */
  order: number[];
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

/** True when the page re-rendered the row with different elements since the drag. */
export function isStale(reorder: PendingReorder): boolean {
  const now = siblingsOf(reorder.parent);
  return (
    now.length !== reorder.children.length ||
    reorder.children.some((child) => !now.includes(child))
  );
}

export function applyOrder(reorder: PendingReorder): void {
  reorder.order.forEach((childIndex, position) => {
    reorder.children[childIndex].style.order = String(position);
  });
}

export function restoreOrder(reorder: PendingReorder): void {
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
  const items = reorder.children.map((child, index) => {
    const source = readReactSource(child);
    return {
      index,
      newIndex: reorder.order.indexOf(index),
      label: itemLabel(child),
      sourceFile: source.sourceFile,
      lineNumber: source.lineNumber,
    };
  });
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
