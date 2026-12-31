import { describeElement, getElementDisplayLabel } from '@pixelagent/shared';
import { alphaOf } from '../lint/lintRules';

const COMPONENTS = [
  'button, [role="button"], input, select, textarea',
  'table, [role="table"], [role="grid"]',
  'dialog, [role="dialog"], [role="alertdialog"]',
  'nav, [role="navigation"]',
  'aside, [role="complementary"]',
  'form',
].join();

/** Inside one of these a header or footer belongs to that part, not to the page. */
const SECTIONING = 'article, aside, main, nav, section';

/** A rounded surface that holds more than one thing. */
function isCard(element: Element): boolean {
  const style = getComputedStyle(element);
  return (
    element.childElementCount > 1 &&
    parseFloat(style.borderRadius) > 0 &&
    (alphaOf(style.backgroundColor) > 0 ||
      /gradient|url/.test(style.backgroundImage) ||
      parseFloat(style.borderTopWidth) > 0 ||
      /\d/.test(style.boxShadow))
  );
}

function isComponent(node: Element): boolean {
  return (
    node.matches(COMPONENTS) ||
    (node.matches('header, footer') && !node.parentElement?.closest(SECTIONING)) ||
    isCard(node)
  );
}

/** The element and what it is in, innermost first, without the page itself. */
function withAncestors(element: Element): Element[] {
  const chain: Element[] = [];
  for (let node: Element | null = element; node && node !== document.body; node = node.parentElement) {
    chain.push(node);
  }
  return chain;
}

/**
 * The component an element is in: the innermost button, field, table, dialog,
 * nav bar, sidebar, form, page header or footer, or card around it. Outside
 * all of those, the nearest box that holds more than one thing, else the
 * element itself.
 */
export function componentAt(element: Element): Element {
  const chain = withAncestors(element);
  return chain.find(isComponent) ?? chain.find((node) => node.childElementCount > 1) ?? element;
}

/** The nearest box around a component that holds more text, or null where only the page does. */
export function widerThan(root: Element): Element | null {
  const textOf = (node: Element) => node.textContent!.trim();
  return withAncestors(root).find((node) => textOf(node) !== textOf(root)) ?? null;
}

/** The element's own name. A box with none (a bare `div`) takes its React component's, where it has one. */
export function nameOf(element: Element): string {
  const own = describeElement(element);
  return own === element.tagName.toLowerCase() ? getElementDisplayLabel(element) : own;
}
