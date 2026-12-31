import { PA_OWN_SELECTOR } from '../annotate/pickElement';

export type OverflowKind = 'clipped' | 'spill' | 'page-scroll';

export interface OverflowFinding {
  element: Element;
  kind: OverflowKind;
  /** How far the content runs past the box (or the page past the viewport). */
  px: number;
  /** The same, sideways and downwards, each 0 where the box fits or scrolls. */
  x: number;
  y: number;
  /** This box runs past the page edge, so it is what makes the page scroll. */
  scrollsPage?: boolean;
}

const HIDING = new Set(['hidden', 'clip']);

function measure(element: Element): Pick<OverflowFinding, 'kind' | 'px' | 'x' | 'y'> | null {
  const dx = element.scrollWidth - element.clientWidth;
  const dy = element.scrollHeight - element.clientHeight;
  if (dx <= 0 && dy <= 0) return null;

  const style = getComputedStyle(element);
  const axes = [
    { axis: 'x', over: dx, mode: style.overflowX || 'visible' },
    { axis: 'y', over: dy, mode: style.overflowY || 'visible' },
  ].filter((axis) => axis.over > 0 && (axis.mode === 'visible' || HIDING.has(axis.mode)));
  if (axes.length === 0) return null;

  return {
    kind: axes.some((axis) => HIDING.has(axis.mode)) ? 'clipped' : 'spill',
    px: Math.max(...axes.map((axis) => axis.over)),
    x: axes.find(({ axis }) => axis === 'x')?.over ?? 0,
    y: axes.find(({ axis }) => axis === 'y')?.over ?? 0,
  };
}

/** Whether what spills out of `element` sideways reaches the page edge unclipped. */
function reachesPage(element: Element, page: Element): boolean {
  for (let box = element.parentElement; box && box !== page; box = box.parentElement) {
    if ((getComputedStyle(box).overflowX || 'visible') !== 'visible') return false;
  }
  return true;
}

/**
 * Find boxes under `root` whose content does not fit: `clipped` when the box
 * hides its overflow (cut off or ellipsised), `spill` when the overflow is
 * visible and runs out of the box, plus `page-scroll` on the document element
 * when the page scrolls sideways. Scroll containers are meant to overflow and
 * are ignored, as is PixelAgent's own UI.
 */
export function detectOverflow(root: Element): OverflowFinding[] {
  const page = root.ownerDocument.documentElement;
  const pageOver = page.scrollWidth - page.clientWidth;
  const scrollX = root.ownerDocument.defaultView?.scrollX ?? 0;

  const findings: OverflowFinding[] = [];
  for (const element of [root, ...Array.from(root.querySelectorAll('*'))]) {
    if (element.closest(PA_OWN_SELECTOR)) continue;
    const measured = measure(element);
    if (!measured) continue;
    const scrollsPage =
      pageOver > 0 &&
      measured.kind === 'spill' &&
      element.getBoundingClientRect().left + scrollX + element.scrollWidth > page.clientWidth &&
      reachesPage(element, page);
    findings.push({ element, ...measured, scrollsPage });
  }

  if (pageOver > 0) {
    findings.push({ element: page, kind: 'page-scroll', px: pageOver, x: pageOver, y: 0 });
  }
  return findings;
}

const UNREAD = '[aria-hidden="true"]';

/** A box hidden from assistive technology that repeats the text of another finding and overflows as it does. */
function copies(finding: OverflowFinding, findings: OverflowFinding[]): boolean {
  return (
    finding.element.closest(UNREAD) !== null &&
    findings.some(
      (other) =>
        other.element.closest(UNREAD) === null &&
        other.kind === finding.kind &&
        other.px === finding.px &&
        other.element.textContent === finding.element.textContent
    )
  );
}

/**
 * Findings in `current` that were not already present in `baseline`, sideways
 * and downwards told apart (a box may cut its art off below by design), reduced
 * to the innermost box of each chain. New page scroll is folded into the box
 * that causes it when one is found, and listed on its own otherwise. A text
 * shown twice, once as a copy hidden from assistive technology, is listed once.
 */
export function newFindings(
  current: OverflowFinding[],
  baseline: OverflowFinding[]
): OverflowFinding[] {
  const fresh = current.flatMap((finding) => {
    const before = baseline.find((b) => b.element === finding.element && b.kind === finding.kind);
    const px = Math.max(before?.x ? 0 : finding.x, before?.y ? 0 : finding.y);
    return px > 0 ? [{ ...finding, px }] : [];
  });
  const pageIsNew = fresh.some((finding) => finding.kind === 'page-scroll');
  // Note: overflow propagates to every visible-overflow ancestor, so keep
  // only the innermost new box (O(findings²)); group by cause if this hides
  // an independent problem on an ancestor.
  const innermost = fresh
    .filter(
      (outer) =>
        outer.kind === 'page-scroll' ||
        !fresh.some(
          (inner) => inner.element !== outer.element && outer.element.contains(inner.element)
        )
    )
    .map((finding) => ({ ...finding, scrollsPage: pageIsNew && !!finding.scrollsPage }));

  const pageExplained = innermost.some((finding) => finding.scrollsPage);
  return innermost.filter(
    (finding) => !(finding.kind === 'page-scroll' && pageExplained) && !copies(finding, innermost)
  );
}

export interface OverflowGroup {
  name: string;
  kind: OverflowKind;
  elements: Element[];
  /** The least and the most any of them runs over. */
  min: number;
  max: number;
  scrollsPage: boolean;
}

/**
 * One row for the boxes that share a name and overflow the same way, however
 * far each runs over, in the order the first of each was found. Page scroll
 * stays a row of its own.
 */
export function groupFindings(
  findings: Omit<OverflowFinding, 'x' | 'y'>[],
  nameOf: (element: Element) => string
): OverflowGroup[] {
  const groups = new Map<string, OverflowGroup>();
  for (const { element, kind, px, scrollsPage } of findings) {
    const name = kind === 'page-scroll' ? 'Page' : nameOf(element);
    const group = groups.get(`${kind}|${name}`);
    if (group) {
      group.elements.push(element);
      group.min = Math.min(group.min, px);
      group.max = Math.max(group.max, px);
      group.scrollsPage ||= !!scrollsPage;
    } else {
      groups.set(`${kind}|${name}`, { name, kind, elements: [element], min: px, max: px, scrollsPage: !!scrollsPage });
    }
  }
  return Array.from(groups.values());
}
