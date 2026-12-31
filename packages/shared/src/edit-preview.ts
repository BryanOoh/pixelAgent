import type { ElementState, StyleChange, TargetScope } from './types.js';
import { getAllInstancesSelector } from './dom.js';

export const PA_PREVIEW_CLASSES_ATTR = 'data-pa-preview-classes';
export const PA_PREVIEW_DISABLED_CLASS = 'pa-preview-disabled';
const PA_PREVIEW_FOCUS_ATTR = 'data-pa-preview-focus';

const TAILWIND_VARIANT_PREFIX: Partial<Record<ElementState, string>> = {
  hover: 'hover:',
  focus: 'focus:',
  active: 'active:',
  disabled: 'disabled:',
};

/** Properties that place one item among its siblings, so they never go to every instance. */
export const INSTANCE_ONLY_PROPERTIES: ReadonlySet<string> = new Set(['grid-column', 'grid-row']);

/** One element's pending changes, grouped by the scope each group goes out under. */
export function changesByScope(
  changes: StyleChange[],
  scope: TargetScope
): Array<{ scope: TargetScope; changes: StyleChange[] }> {
  if (scope === 'this-instance') return [{ scope, changes }];
  const own = changes.filter((change) => INSTANCE_ONLY_PROPERTIES.has(change.property));
  const shared = changes.filter((change) => !INSTANCE_ONLY_PROPERTIES.has(change.property));
  return [
    { scope, changes: shared },
    { scope: 'this-instance' as const, changes: own },
  ].filter((group) => group.changes.length > 0);
}

/** Elements that receive live style/text preview for the current scope. */
export function getPreviewTargets(element: Element, scope: TargetScope): HTMLElement[] {
  if (scope === 'this-instance') {
    return [element as HTMLElement];
  }
  const selector = getAllInstancesSelector(element);
  try {
    return Array.from(document.querySelectorAll(selector)).filter(
      (el): el is HTMLElement => el instanceof HTMLElement
    );
  } catch {
    return [element as HTMLElement];
  }
}

export function applyTailwindStatePreview(
  elements: HTMLElement[],
  state: ElementState
): void {
  clearTailwindStatePreview(elements);

  if (state === 'normal') return;

  const variantPrefix = TAILWIND_VARIANT_PREFIX[state];
  if (!variantPrefix) return;

  for (const el of elements) {
    if (state === 'focus' && typeof el.focus === 'function') {
      el.focus({ preventScroll: true });
      el.setAttribute(PA_PREVIEW_FOCUS_ATTR, '');
      continue;
    }

    if (state === 'disabled') {
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLButtonElement ||
        el instanceof HTMLSelectElement
      ) {
        el.disabled = true;
      } else {
        el.setAttribute('aria-disabled', 'true');
        el.classList.add(PA_PREVIEW_DISABLED_CLASS);
      }
      continue;
    }

    const added: string[] = [];
    for (const cls of Array.from(el.classList)) {
      if (!cls.startsWith(variantPrefix)) continue;
      const stripped = cls.slice(variantPrefix.length);
      if (!stripped || el.classList.contains(stripped)) continue;
      el.classList.add(stripped);
      added.push(stripped);
    }
    if (added.length > 0) {
      el.setAttribute(PA_PREVIEW_CLASSES_ATTR, added.join(' '));
    }
  }
}

export function clearTailwindStatePreview(elements: HTMLElement[]): void {
  for (const el of elements) {
    const added = el.getAttribute(PA_PREVIEW_CLASSES_ATTR);
    if (added) {
      for (const cls of added.split(/\s+/).filter(Boolean)) {
        el.classList.remove(cls);
      }
      el.removeAttribute(PA_PREVIEW_CLASSES_ATTR);
    }

    if (el.hasAttribute(PA_PREVIEW_FOCUS_ATTR)) {
      el.removeAttribute(PA_PREVIEW_FOCUS_ATTR);
      el.blur();
    }

    el.removeAttribute('aria-disabled');
    el.classList.remove(PA_PREVIEW_DISABLED_CLASS);

    if (
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLButtonElement ||
      el instanceof HTMLSelectElement
    ) {
      el.disabled = false;
    }
  }
}

export interface InlineStyleSnapshot {
  element: HTMLElement;
  properties: Record<string, string>;
}

export function captureInlineStyles(
  elements: HTMLElement[],
  properties: string[]
): InlineStyleSnapshot[] {
  return elements.map((element) => {
    const props: Record<string, string> = {};
    for (const property of properties) {
      props[property] = element.style.getPropertyValue(property);
    }
    return { element, properties: props };
  });
}

export function restoreInlineStyles(snapshots: InlineStyleSnapshot[]): void {
  for (const { element, properties } of snapshots) {
    for (const [property, value] of Object.entries(properties)) {
      if (value) {
        element.style.setProperty(property, value);
      } else {
        element.style.removeProperty(property);
      }
    }
  }
}

export interface TextSnapshot {
  element: HTMLElement;
  kind: 'textContent' | 'value';
  value: string;
}

export function captureTextSnapshot(
  element: HTMLElement,
  kind: 'textContent' | 'value'
): TextSnapshot {
  if (kind === 'value' && (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
    return { element, kind, value: element.value };
  }
  return { element, kind, value: element.textContent ?? '' };
}

export function restoreTextSnapshot(snapshot: TextSnapshot): void {
  if (snapshot.kind === 'value') {
    if (
      snapshot.element instanceof HTMLInputElement ||
      snapshot.element instanceof HTMLTextAreaElement
    ) {
      snapshot.element.value = snapshot.value;
    }
    return;
  }
  if (snapshot.element.textContent !== snapshot.value) {
    snapshot.element.textContent = snapshot.value;
  }
}

function eachStyleRule(
  visit: (rule: CSSStyleRule, wrap: (css: string) => string) => void
): void {
  function walk(rules: CSSRuleList, wrap: (css: string) => string): void {
    for (const rule of Array.from(rules)) {
      if (rule.type === CSSRule.STYLE_RULE) {
        visit(rule as CSSStyleRule, wrap);
      } else if ('cssRules' in rule) {
        const prelude = rule.cssText.slice(0, rule.cssText.indexOf('{'));
        walk((rule as CSSGroupingRule).cssRules, (css) => wrap(`${prelude}{ ${css} }`));
      }
    }
  }

  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    walk(rules, (css) => css);
  }
}

function matchesSelector(element: Element, selector: string): boolean {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
}

export const PA_PIN_ATTR = 'data-pa-pin';

function heldSelector(selector: string, state: Exclude<ElementState, 'normal'>): string {
  return selector.replace(
    new RegExp(`:${state}(-visible|-within)?(?![\\w-])`, 'g'),
    `[${PA_PIN_ATTR}="${state}"]`
  );
}

/**
 * Hold an element in a pseudo-state so everything that state reveals stays on
 * screen and can be selected. Returns the function that releases it.
 */
export function pinState(
  element: Element,
  state: Exclude<ElementState, 'normal'>
): () => void {
  const css: string[] = [];
  eachStyleRule((rule, wrap) => {
    const selector = heldSelector(rule.selectorText, state);
    if (selector === rule.selectorText) return;
    css.push(wrap(`${selector} { ${rule.style.cssText} }`));
    css.push(wrap(`${selector} { pointer-events: auto !important; }`));
  });

  // Note: the copied rules sit last in the cascade, so they beat a later rule of equal specificity; copy them next to their originals if that shows.
  const style = document.createElement('style');
  style.setAttribute(PA_PIN_ATTR, '');
  style.textContent = css.join('\n');
  document.head.appendChild(style);

  const marked: Element[] = [];
  const reachesAncestors = state === 'hover' || state === 'active';
  for (let el: Element | null = element; el; el = reachesAncestors ? el.parentElement : null) {
    el.setAttribute(PA_PIN_ATTR, state);
    marked.push(el);
  }

  return () => {
    style.remove();
    for (const el of marked) el.removeAttribute(PA_PIN_ATTR);
  };
}

/**
 * The stylesheet rule that gives a pinned element its value for a property:
 * the last `:state` rule that matches it while the pin is held and declares
 * the property. Null when the value comes from the element's base rules.
 */
export function pinnedRuleSelector(
  element: Element,
  state: Exclude<ElementState, 'normal'>,
  property: string
): string | null {
  let found: string | null = null;
  // Note: last rule in source order wins, specificity ignored; compare specificity if two state rules ever disagree.
  eachStyleRule((rule) => {
    const selector = heldSelector(rule.selectorText, state);
    if (selector === rule.selectorText || !rule.style.getPropertyValue(property)) return;
    if (matchesSelector(element, selector)) found = rule.selectorText;
  });
  return found;
}

export interface ElementVariable {
  name: string;
  value: string;
  /** The element the variable is set on; a live preview overrides it there. */
  owner: HTMLElement;
  /** Selector of the stylesheet rule that defines it; null when it is set inline. */
  ruleSelector: string | null;
}

type VariableDefinitions = Map<string, Array<{ selector: string; value: string }>>;

function collectDefinitions(
  definitions: VariableDefinitions,
  rule: CSSStyleRule,
  wrap: (css: string) => string
): void {
  // Note: Tailwind's own variables (--tw-*, everything in its theme layer) are left out because Apply has no source rule to write them to; tokens a project adds through @theme are hidden with them.
  const within = wrap('');
  const media = [...within.matchAll(/@media([^{]*)\{/g)];
  if (media.some(([, condition]) => !window.matchMedia(condition.trim()).matches)) return;
  const theme = within.includes('@layer theme');
  for (const prop of Array.from(rule.style)) {
    if (!prop.startsWith('--') || prop.startsWith('--tw-') || theme) continue;
    const list = definitions.get(prop) ?? [];
    list.unshift({ selector: rule.selectorText, value: rule.style.getPropertyValue(prop).trim() });
    definitions.set(prop, list);
  }
}

function nearestDefinition(
  name: string,
  from: HTMLElement,
  definitions: VariableDefinitions
): ElementVariable | null {
  for (let el: HTMLElement | null = from; el; el = el.parentElement) {
    const inline = el.style.getPropertyValue(name).trim();
    if (inline) return { name, value: inline, owner: el, ruleSelector: null };
    const owner = el;
    const rule = (definitions.get(name) ?? []).find((d) => matchesSelector(owner, d.selector));
    if (rule) return { name, value: rule.value, owner, ruleSelector: rule.selector };
  }
  return null;
}

/**
 * Custom properties the rules matching this element read through `var()`,
 * each with the nearest place that defines it.
 */
export function readElementVariables(element: Element): ElementVariable[] {
  // Note: only direct var() uses on the element; a variable reached through another variable is not listed.
  const used = new Set<string>();
  const definitions: VariableDefinitions = new Map();
  const collect = (cssText: string) => {
    for (const m of cssText.matchAll(/var\(\s*(--[\w-]+)/g)) used.add(m[1]);
  };

  eachStyleRule((rule, wrap) => {
    collectDefinitions(definitions, rule, wrap);
    if (matchesSelector(element, rule.selectorText)) collect(rule.style.cssText);
  });
  collect((element as HTMLElement).style.cssText);

  return [...used].flatMap((name) => nearestDefinition(name, element as HTMLElement, definitions) ?? []);
}

/** The stylesheet rule in effect on the root element for each named token; tokens without one are left out. */
export function readRootVariables(names: Iterable<string>): ElementVariable[] {
  const definitions: VariableDefinitions = new Map();
  eachStyleRule((rule, wrap) => collectDefinitions(definitions, rule, wrap));
  return [...names].flatMap((name) => {
    const found = nearestDefinition(name, document.documentElement, definitions);
    return found?.ruleSelector ? found : [];
  });
}

export interface RootVariant {
  attr: string;
  values: string[];
  current: string | null;
  /** For `attr: 'class'`: the values the page itself has on, which a switch leaves on. */
  others?: string[];
}

/**
 * Switches on the root element (theme, density, design variant) that the
 * stylesheets branch on, with every value a rule mentions: `data-*`
 * attributes, and a theme class under `attr: 'class'`. A page can have several
 * of those classes on at once; `dark` or `light` is then the current one.
 */
export function readRootVariants(): RootVariant[] {
  const root = document.documentElement;
  const found = new Map<string, Set<string>>();
  const classes = new Set<string>();
  eachStyleRule((rule) => {
    // Note: class themes are found by the `.dark` / `.light` convention or an explicit `html.name`; any other class switch on the root is missed.
    for (const m of rule.selectorText.matchAll(
      /(?:^|[\s,(>+~])\.(dark|light)(?![\w\\-])|(?:html|:root)\.([a-zA-Z_][\w-]*)/g
    )) {
      classes.add(m[1] ?? m[2]);
    }
    for (const selector of rule.selectorText.split(',')) {
      const first = selector.trim().split(/[\s>+~]/)[0];
      const onRoot = /^(html|:root)/.test(first);
      for (const m of first.matchAll(/\[(data-[\w-]+)[\^$*~|]?=["']?([^"'\]]+)["']?\]/g)) {
        if (!onRoot && !(first.startsWith('[') && root.hasAttribute(m[1]))) continue;
        const values = found.get(m[1]) ?? new Set<string>();
        values.add(m[2]);
        found.set(m[1], values);
      }
    }
  });
  const variants: RootVariant[] = Array.from(found, ([attr, values]) => ({
    attr,
    values: Array.from(values).sort(),
    current: root.getAttribute(attr),
  }));
  if (classes.size > 0) {
    const values = Array.from(classes).sort();
    const on = values.filter((v) => root.classList.contains(v));
    const current = on.find((v) => v === 'dark' || v === 'light') ?? on[0] ?? null;
    variants.push({ attr: 'class', values, current, others: on.filter((v) => v !== current) });
  }
  return variants;
}

/**
 * Put the root element in `value` of a variant in place of its current one, or
 * take the current one off for null. Other classes on the root are the page's.
 */
export function setRootVariant(variant: RootVariant, value: string | null): void {
  const root = document.documentElement;
  if (variant.attr === 'class') {
    if (variant.current && !variant.others?.includes(variant.current)) root.classList.remove(variant.current);
    if (value) root.classList.add(value);
  } else if (value === null) {
    root.removeAttribute(variant.attr);
  } else {
    root.setAttribute(variant.attr, value);
  }
}

/** The stylesheet selector an edit belongs to when it should only hold under a root variant. */
export function variantRuleSelector(
  elementSelector: string,
  state: ElementState,
  variant: { attr: string; value: string }
): string | null {
  const className = elementSelector.match(/\.([a-zA-Z_][\w-]*)/g)?.at(-1);
  if (!className) return null;
  const root =
    variant.attr === 'class' ? `html.${variant.value}` : `html[${variant.attr}="${variant.value}"]`;
  return `${root} ${className}${state === 'normal' ? '' : `:${state}`}`;
}
