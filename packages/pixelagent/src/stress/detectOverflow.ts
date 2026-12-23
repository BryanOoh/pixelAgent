import { PA_OWN_SELECTOR } from '../annotate/pickElement';

export type OverflowKind = 'clipped' | 'spill' | 'page-scroll';

export interface OverflowFinding {
  element: Element;
  kind: OverflowKind;
  /** How far the content runs past the box (or the page past the viewport). */
  px: number;
  /** This box runs past the page edge, so it is what makes the page scroll. */
  scrollsPage?: boolean;
}

const HIDING = new Set(['hidden', 'clip']);

function measure(element: Element): Pick<OverflowFinding, 'kind' | 'px'> | null {
  const dx = element.scrollWidth - element.clientWidth;
  const dy = element.scrollHeight - element.clientHeight;
  if (dx <= 0 && dy <= 0) return null;

  const style = getComputedStyle(element);
  const axes = [
    { over: dx, mode: style.overflowX || 'visible' },
    { over: dy, mode: style.overflowY || 'visible' },
  ].filter((axis) => axis.over > 0 && (axis.mode === 'visible' || HIDING.has(axis.mode)));
  if (axes.length === 0) return null;

  return {
    kind: axes.some((axis) => HIDING.has(axis.mode)) ? 'clipped' : 'spill',
    px: Math.max(...axes.map((axis) => axis.over)),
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
    findings.push({ element: page, kind: 'page-scroll', px: pageOver });
  }
  return findings;
}

/**
 * Findings in `current` that were not already present in `baseline`, reduced
 * to the innermost box of each chain. New page scroll is folded into the box
 * that causes it when one is found, and listed on its own otherwise.
 */
export function newFindings(
  current: OverflowFinding[],
  baseline: OverflowFinding[]
): OverflowFinding[] {
  const fresh = current.filter(
    (finding) =>
      !baseline.some((b) => b.element === finding.element && b.kind === finding.kind)
  );
  const pageIsNew = fresh.some((finding) => finding.kind === 'page-scroll');
  // ponytail: overflow propagates to every visible-overflow ancestor, so keep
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
  return innermost.filter((finding) => !(finding.kind === 'page-scroll' && pageExplained));
}
