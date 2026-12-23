import { PA_OWN_SELECTOR } from '../annotate/pickElement';
import { alphaOf, type SiblingSample, type StyleSample } from './lintRules';

// ponytail: the scan stops after this many visible elements so one press stays
// responsive on a huge page; scan in idle-time chunks if real pages hit it.
export const MAX_SCANNED = 3000;

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const;
const TEXT_CONTROLS = 'input,textarea,select';
const REPLACED = 'img,video,canvas,iframe';

export interface PageScan {
  samples: StyleSample<Element>[];
  /** Scanned children, one array per parent. */
  siblings: SiblingSample<Element>[][];
  capped: boolean;
}

function paintsText(element: Element): boolean {
  return (
    element.matches(TEXT_CONTROLS) ||
    Array.from(element.childNodes).some(
      (node) => node.nodeType === Node.TEXT_NODE && (node as Text).data.trim() !== ''
    )
  );
}

/**
 * Read the computed values the lint compares, from every visible element under
 * `root` (and `root` itself) except PixelAgent's own UI. Read-only. Inherited
 * properties (`color`, `font-size`) are sampled for tokens only where the
 * element paints text of its own, so one declaration is not counted once per
 * descendant; border colour and radius only where they can be seen.
 */
export function scanPage(root: Element): PageScan {
  const samples: StyleSample<Element>[] = [];
  const byParent = new Map<Element, SiblingSample<Element>[]>();
  let scanned = 0;
  let capped = false;

  for (const element of [root, ...Array.from(root.querySelectorAll('*'))]) {
    if (element.closest(PA_OWN_SELECTOR) || element.getClientRects().length === 0) continue;
    const style = getComputedStyle(element);
    if (style.visibility !== 'visible') continue;
    if (scanned === MAX_SCANNED) {
      capped = true;
      break;
    }
    scanned += 1;

    const add = (label: string, kind: StyleSample<Element>['kind'], value: string) =>
      samples.push({ element, label, kind, value });

    if (paintsText(element)) {
      add('color', 'color', style.color);
      add('font-size', 'text', style.fontSize);
    }

    const filled = alphaOf(style.backgroundColor) > 0;
    if (filled) add('background-color', 'color', style.backgroundColor);

    let bordered = false;
    for (const side of SIDES) {
      add('padding', 'space', style.getPropertyValue(`padding-${side}`));
      const borderColor = style.getPropertyValue(`border-${side}-color`);
      if (parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 && alphaOf(borderColor) > 0) {
        bordered = true;
        add('border-color', 'color', borderColor);
      }
    }

    const radiusShows =
      filled ||
      bordered ||
      style.backgroundImage !== 'none' ||
      style.boxShadow !== 'none' ||
      style.overflowX !== 'visible' ||
      element.matches(REPLACED);
    if (radiusShows) {
      for (const corner of CORNERS) {
        add('border-radius', 'radius', style.getPropertyValue(`border-${corner}-radius`));
      }
    }

    if (/flex|grid/.test(style.display)) {
      add('gap', 'space', style.rowGap);
      add('gap', 'space', style.columnGap);
    }

    const parent = element.parentElement;
    if (parent && element !== root) {
      const sample: SiblingSample<Element> = {
        element,
        tag: element.tagName.toLowerCase(),
        classes: Array.from(element.classList).sort().join(' '),
        values: [
          { property: 'font-size', label: 'font-size', value: style.fontSize },
          { property: 'color', label: 'color', value: style.color },
          ...SIDES.map((side) => ({
            property: `padding-${side}`,
            label: 'padding',
            value: style.getPropertyValue(`padding-${side}`),
          })),
          { property: 'border-radius', label: 'border-radius', value: style.borderRadius },
          { property: 'gap', label: 'gap', value: style.gap },
        ],
      };
      byParent.set(parent, [...(byParent.get(parent) ?? []), sample]);
    }
  }

  return { samples, siblings: Array.from(byParent.values()), capped };
}
