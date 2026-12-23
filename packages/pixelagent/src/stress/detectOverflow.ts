import { PA_OWN_SELECTOR } from '../annotate/pickElement';

export type OverflowKind = 'clipped' | 'spill' | 'page-scroll';

export interface OverflowFinding {
  element: Element;
  kind: OverflowKind;
}

const HIDING = new Set(['hidden', 'clip']);

function classify(element: Element): OverflowKind | null {
  const overX = element.scrollWidth > element.clientWidth;
  const overY = element.scrollHeight > element.clientHeight;
  if (!overX && !overY) return null;

  const style = getComputedStyle(element);
  const x = overX ? style.overflowX || 'visible' : null;
  const y = overY ? style.overflowY || 'visible' : null;
  if ((x && HIDING.has(x)) || (y && HIDING.has(y))) return 'clipped';
  if (x === 'visible' || y === 'visible') return 'spill';
  return null;
}

/**
 * Find boxes under `root` whose content does not fit: `clipped` when the box
 * hides its overflow (cut off or ellipsised), `spill` when the overflow is
 * visible and runs out of the box, plus `page-scroll` on the document element
 * when the page scrolls sideways. Scroll containers are meant to overflow and
 * are ignored, as is PixelAgent's own UI.
 */
export function detectOverflow(root: Element): OverflowFinding[] {
  const findings: OverflowFinding[] = [];
  for (const element of [root, ...Array.from(root.querySelectorAll('*'))]) {
    if (element.closest(PA_OWN_SELECTOR)) continue;
    const kind = classify(element);
    if (kind) findings.push({ element, kind });
  }

  const page = root.ownerDocument.documentElement;
  if (page.scrollWidth > page.clientWidth) {
    findings.push({ element: page, kind: 'page-scroll' });
  }
  return findings;
}

/**
 * Findings in `current` that were not already present in `baseline`, reduced
 * to the innermost box of each chain.
 */
export function newFindings(
  current: OverflowFinding[],
  baseline: OverflowFinding[]
): OverflowFinding[] {
  const fresh = current.filter(
    (finding) =>
      !baseline.some((b) => b.element === finding.element && b.kind === finding.kind)
  );
  // ponytail: overflow propagates to every visible-overflow ancestor, so keep
  // only the innermost new box (O(findings²)); group by cause if this hides
  // an independent problem on an ancestor.
  return fresh.filter(
    (outer) =>
      outer.kind === 'page-scroll' ||
      !fresh.some(
        (inner) => inner.element !== outer.element && outer.element.contains(inner.element)
      )
  );
}
