import { sceneObjectsAt, type ObjectHit } from '../edit/threeObject';

export const PA_OWN_SELECTOR =
  '[data-pixelagent-root],[data-pixelagent-toolbar-portal],[data-pixelagent-picker-portal]';

export function isPixelAgentElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return !!target.closest(PA_OWN_SELECTOR);
}

export function pickElementAt(x: number, y: number): Element | null {
  const elements = document.elementsFromPoint(x, y);
  return (
    elements.find(
      (el) => el instanceof Element && !el.closest(PA_OWN_SELECTOR)
    ) ?? null
  );
}

/**
 * Whether the element itself shows something where it is, as opposed to a
 * wrapper that only holds other elements.
 * Note: a border, an outline or a shadow alone does not count.
 */
function paints(el: Element): boolean {
  const { backgroundColor, backgroundImage, visibility, opacity } = getComputedStyle(el);
  if (visibility === 'hidden' || opacity === '0') return false;
  if (el instanceof SVGElement || /^(img|video|canvas|iframe|input|textarea|select)$/i.test(el.tagName)) {
    return true;
  }
  return (
    backgroundImage !== 'none' ||
    !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(backgroundColor) ||
    [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
  );
}

/**
 * The three.js object drawn at a viewport point, or null where the page shows
 * something else there. A canvas that takes no pointer events is asked too:
 * it is made hittable for the length of one `elementsFromPoint`, which gives
 * the real stacking. The object loses only to an element above its canvas
 * that paints at the point, itself or through a descendant, which covers a
 * button whose picture is in children that take no pointer events. Empty
 * wrappers and anything under the canvas do not hide it.
 * Note: a descendant counts by its box, whether or not it is clipped or
 * stacked under the canvas.
 * `step` walks from the object in front to the ones behind it, and around.
 */
export function pickObjectAt(x: number, y: number, step = 0): ObjectHit | null {
  for (const canvas of document.querySelectorAll('canvas')) {
    const objects = sceneObjectsAt(canvas, x, y);
    if (objects.length === 0) continue;
    const value = canvas.style.getPropertyValue('pointer-events');
    const priority = canvas.style.getPropertyPriority('pointer-events');
    canvas.style.setProperty('pointer-events', 'auto', 'important');
    const stack = document.elementsFromPoint(x, y);
    canvas.style.setProperty('pointer-events', value, priority);
    const at = stack.indexOf(canvas);
    if (at < 0) continue;
    const above = stack.slice(0, at).filter((el) => !el.closest(PA_OWN_SELECTOR));
    const outermost = above.filter((el) => !above.some((other) => other !== el && other.contains(el)));
    const paintsAtPoint = (el: Element) => {
      const box = el.getBoundingClientRect();
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom && paints(el);
    };
    if (above.some(paints)) continue;
    if (outermost.some((el) => [...el.querySelectorAll('*')].some(paintsAtPoint))) continue;
    return objects[step % objects.length];
  }
  return null;
}
