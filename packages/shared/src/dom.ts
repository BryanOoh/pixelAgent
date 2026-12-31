import type { AnnotationEntry, ElementState, StyleChange, TargetScope } from './types.js';

const RELEVANT_STYLE_PROPS = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration',
  'color',
  'background-color',
  'padding',
  'margin',
  'width',
  'height',
  'border-width',
  'border-style',
  'border-color',
  'border-radius',
  'opacity',
  'display',
  'gap',
  'grid-column',
  'grid-row',
  'transition-property',
  'transition-duration',
  'transition-delay',
  'transition-timing-function',
  'animation-name',
  'animation-duration',
  'animation-delay',
  'animation-timing-function',
  'object-position',
  'background-position',
] as const;

function escapeCssIdent(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/([^\w-])/g, '\\$1');
}

export interface CssSelectorOptions {
  /** When false, omit nth-of-type suffixes (for all-instances matching). Default true. */
  disambiguate?: boolean;
}

export function getCssSelector(element: Element, options: CssSelectorOptions = {}): string {
  const disambiguate = options.disambiguate !== false;
  if (element.id) {
    return `#${escapeCssIdent(element.id)}`;
  }

  const testId = element.getAttribute('data-testid');
  if (testId) {
    return `[data-testid="${escapeCssIdent(testId)}"]`;
  }

  const parts: string[] = [];
  let current: Element | null = element;

  while (current && current.nodeType === Node.ELEMENT_NODE) {
    let part = current.tagName.toLowerCase();

    if (current.classList.length > 0) {
      const classes = Array.from(current.classList)
        .slice(0, 4)
        .map((c) => `.${escapeCssIdent(c)}`)
        .join('');
      part += classes;
    }

    if (disambiguate && current.parentElement) {
      const sameTag = Array.from(current.parentElement.children).filter(
        (child) => child.tagName === current!.tagName
      );
      if (sameTag.length > 1) {
        const index = sameTag.indexOf(current) + 1;
        part += `:nth-of-type(${index})`;
      }
    }

    parts.unshift(part);

    if (current.id || current.getAttribute('data-testid')) break;
    current = current.parentElement;
  }

  return parts.join(' > ');
}

/**
 * Short selector matching every DOM instance that shares the element's tag + semantic classes.
 * Used for all-instances preview count and querySelectorAll (e.g. all `a.site-nav-link` in nav).
 */
export function getAllInstancesSelector(element: Element): string {
  if (element.id) {
    return `#${escapeCssIdent(element.id)}`;
  }

  const testId = element.getAttribute('data-testid');
  if (testId) {
    return `[data-testid="${escapeCssIdent(testId)}"]`;
  }

  const tag = element.tagName.toLowerCase();
  const semanticClasses = Array.from(element.classList).filter(
    (c) => !INTERNAL_CLASS_RE.test(c) && !isUtilityClass(c)
  );

  if (semanticClasses.length > 0) {
    return (
      tag + semanticClasses.slice(0, 4).map((c) => `.${escapeCssIdent(c)}`).join('')
    );
  }

  return getCssSelector(element, { disambiguate: false });
}

/** How many elements on the page match {@link getAllInstancesSelector}. */
export function countElementInstances(element: Element): number {
  if (typeof document === 'undefined') return 1;
  const selector = getAllInstancesSelector(element);
  try {
    return document.querySelectorAll(selector).length;
  } catch {
    return 1;
  }
}

/** Selector stored in Apply payload and used for scope-aware matching. */
export function getScopeSelector(element: Element, scope: TargetScope): string {
  if (scope === 'this-instance') {
    return getCssSelector(element, { disambiguate: true });
  }
  return getAllInstancesSelector(element);
}

export function getApplyStylingSystem(
  element: Element,
  scope: TargetScope
): import('./types.js').StylingSystem {
  const detected = detectStylingSystem(element);
  if (
    scope === 'this-instance' &&
    (detected === 'global-css' || detected === 'css-modules') &&
    countElementInstances(element) > 1
  ) {
    return 'inline';
  }
  return detected;
}

const TAILWIND_CLASS_RE =
  /\b(flex|grid|inline|block|hidden|p-|px-|py-|pt-|pr-|pb-|pl-|m-|mx-|my-|mt-|mr-|mb-|ml-|text-|bg-|rounded|w-|h-|gap-|opacity-|border-|items-|justify-|font-|leading-|max-w-|min-h-)/;

const INTERNAL_CLASS_RE = /^(pa-|pixelagent)/i;
const GENERIC_COMPONENT_NAMES = new Set([
  'Anonymous',
  'Fragment',
  'StrictMode',
  'Suspense',
]);

/** Root/layout wrappers — too coarse for element labels (design mode skips these). */
const ROOT_WRAPPER_NAMES = new Set([
  'App',
  'Root',
  'Layout',
  'Page',
  'Providers',
  'Provider',
  'ThemeProvider',
  'Router',
  'BrowserRouter',
  'Document',
  'Html',
  'Body',
]);

function isRootWrapperName(name: string): boolean {
  // /^__/ catches framework internals like __next_root_layout_boundary__
  // that Next.js inserts above user components in the fiber tree.
  return ROOT_WRAPPER_NAMES.has(name) || /^Next/.test(name) || /^__/.test(name);
}

const TEXT_PREVIEW_TAGS = new Set([
  'button',
  'a',
  'label',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'span',
  'li',
  'td',
  'th',
]);

function truncateDisplayLabel(value: string, max = 48): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

function isUtilityClass(className: string): boolean {
  return TAILWIND_CLASS_RE.test(className);
}

function resolveFiberTypeName(type: unknown): string | null {
  if (typeof type === 'function') {
    const fn = type as { displayName?: string; name?: string };
    const name = fn.displayName || fn.name;
    if (name && !GENERIC_COMPONENT_NAMES.has(name)) return name;
  }

  if (typeof type === 'object' && type !== null) {
    const obj = type as {
      displayName?: string;
      render?: { displayName?: string; name?: string };
      type?: unknown;
    };
    if (obj.displayName && !GENERIC_COMPONENT_NAMES.has(obj.displayName)) {
      return obj.displayName;
    }
    if (typeof obj.render === 'function') {
      const render = obj.render as { displayName?: string; name?: string };
      const name = render.displayName || render.name;
      if (name && !GENERIC_COMPONENT_NAMES.has(name)) return name;
    }
    if (obj.type) return resolveFiberTypeName(obj.type);
  }

  return null;
}

// Production bundlers (Terser, SWC) mangle component function names down to
// 1–2 characters (`S`, `e`, `Ab`). Those reveal nothing to a designer, so we
// skip them and let getElementDisplayLabel fall through to tag + text/class.
function isLikelyMinifiedName(name: string): boolean {
  return name.length <= 2;
}

/** Nearest React component name for design-mode-style labels. */
export function getNearestReactComponentName(element: Element): string | null {
  const fiberKey = Object.keys(element).find(
    (key) => key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')
  );
  if (!fiberKey) return null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let fiber: any = (element as unknown as Record<string, unknown>)[fiberKey];

  while (fiber) {
    const name = resolveFiberTypeName(fiber.type);
    if (name && !isRootWrapperName(name) && !isLikelyMinifiedName(name)) return name;
    fiber = fiber.return;
  }

  return null;
}

function pickDisplayClass(element: Element): string | null {
  for (const className of element.classList) {
    if (INTERNAL_CLASS_RE.test(className)) continue;
    if (isUtilityClass(className)) continue;
    if (className.length > 40) continue;
    return className;
  }
  return null;
}

function getDirectTextPreview(element: Element): string | null {
  const html = element as HTMLElement;
  const raw = (html.innerText || html.textContent || '').trim().replace(/\s+/g, ' ');
  if (!raw) return null;
  return raw.length > 28 ? `${raw.slice(0, 27)}…` : raw;
}

/**
 * Short, human-readable label for overlays (design-mode style).
 * Full selectors remain in copy payloads via getCssSelector.
 */
export function getElementDisplayLabel(element: Element): string {
  return getNearestReactComponentName(element) ?? describeElement(element);
}

/** The element's own name: its id, its tag and class, its label or its text. */
export function describeElement(element: Element): string {
  const tag = element.tagName.toLowerCase();
  const id = element.id?.trim();
  if (id && id.length <= 48 && !/\s/.test(id)) {
    return `#${id}`;
  }

  const displayClass = pickDisplayClass(element);
  if (displayClass) return `${tag}.${displayClass}`;

  const ariaLabel = element.getAttribute('aria-label')?.trim();
  if (ariaLabel) return truncateDisplayLabel(`${tag} · ${ariaLabel}`);

  const title = element.getAttribute('title')?.trim();
  if (title && (tag === 'button' || tag === 'a' || element.getAttribute('role') === 'button')) {
    return truncateDisplayLabel(title);
  }

  if (TEXT_PREVIEW_TAGS.has(tag)) {
    const text = getDirectTextPreview(element);
    if (text) return truncateDisplayLabel(`${tag} · ${text}`);
  }

  return tag;
}

export function getDomPath(element: Element): string {
  const parts: string[] = [];
  let current: Element | null = element;

  while (current && current.nodeType === Node.ELEMENT_NODE) {
    const tag = current.tagName.toLowerCase();
    const index =
      current.parentElement
        ? Array.from(current.parentElement.children).indexOf(current) + 1
        : 1;
    parts.unshift(`${tag}:nth-child(${index})`);
    current = current.parentElement;
  }

  return parts.join(' > ');
}

/** Resolve a live DOM element from a stored domPath (annotate → edit handoff). */
export function elementFromDomPath(domPath: string): Element | null {
  if (typeof document === 'undefined') return null;

  const parts = domPath.split(' > ').filter(Boolean);
  if (parts.length === 0) return null;

  let current: Element | null = document.documentElement;

  for (const part of parts) {
    const match = part.match(/^([a-z0-9-]+):nth-child\((\d+)\)$/i);
    if (!match || !current) return null;

    const tag = match[1].toLowerCase();
    const index = parseInt(match[2], 10) - 1;
    const child: Element | undefined = current.children[index] as Element | undefined;

    if (!child || child.tagName.toLowerCase() !== tag) {
      return null;
    }
    current = child;
  }

  return current;
}

/** Resolve element from an annotation entry (selector first, domPath fallback). */
export function resolveElementFromEntry(entry: AnnotationEntry): Element | null {
  if (entry.domPath) {
    const fromPath = elementFromDomPath(entry.domPath);
    if (fromPath) return fromPath;
  }

  try {
    const el = document.querySelector(entry.selector);
    if (el instanceof Element) return el;
  } catch {
    // Invalid selector
  }

  return null;
}

/** Non-empty trimmed text from the current window selection. */
export function getWindowSelectionText(): string | undefined {
  if (typeof window === 'undefined') return undefined;

  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return undefined;
  }

  const text = selection.toString().replace(/\s+/g, ' ').trim();
  return text.length > 0 ? text : undefined;
}

export function getRelevantComputedStyles(element: Element): Record<string, string> {
  const computed = getComputedStyle(element);
  const styles: Record<string, string> = {};

  for (const prop of RELEVANT_STYLE_PROPS) {
    const value = computed.getPropertyValue(prop);
    if (value) {
      styles[prop] = value;
    }
  }

  return styles;
}

/**
 * Walk every reachable stylesheet for rule declarations targeted at this
 * element's pseudo-state (`:hover`, `:focus`, `:active`, `:disabled`). Used
 * to surface "what does the element look like in this state?" in the Edit
 * panel and as the inline preview override when the user toggles into that
 * state. Cross-origin sheets that throw on `cssRules` access are silently
 * skipped.
 */
export function readStateRuleDeclarations(
  element: Element,
  state: 'hover' | 'focus' | 'active' | 'disabled'
): Record<string, string> {
  const out: Record<string, string> = {};
  const pseudo = `:${state}`;
  const seenSheets = new WeakSet<CSSStyleSheet>();

  function walk(rules: CSSRuleList): void {
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i];
      if (rule.type === CSSRule.STYLE_RULE) {
        const styleRule = rule as CSSStyleRule;
        const selectors = styleRule.selectorText.split(',').map((s) => s.trim());
        for (const sel of selectors) {
          if (!sel.endsWith(pseudo)) continue;
          const baseSel = sel.slice(0, -pseudo.length).trim() || '*';
          try {
            if (element.matches(baseSel)) {
              for (let j = 0; j < styleRule.style.length; j++) {
                const prop = styleRule.style[j];
                const val = styleRule.style.getPropertyValue(prop);
                if (val) out[prop] = val;
              }
              break;
            }
          } catch {
            // Invalid selector (e.g. unsupported pseudo); skip.
          }
        }
      } else if (
        rule.type === CSSRule.MEDIA_RULE ||
        rule.type === CSSRule.SUPPORTS_RULE
      ) {
        walk((rule as CSSGroupingRule).cssRules);
      }
    }
  }

  for (const sheet of Array.from(document.styleSheets)) {
    if (seenSheets.has(sheet)) continue;
    seenSheets.add(sheet);
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    walk(rules);
  }

  return out;
}

export function formatComputedStyles(styles: Record<string, string>): string {
  return Object.entries(styles)
    .map(([key, value]) => `${key}:${value}`)
    .join(' | ');
}

function objectName(object: NonNullable<AnnotationEntry['object']>): string {
  return object.name ? `${object.name} (${object.type})` : object.type;
}

export function formatAnnotation(entry: AnnotationEntry): string {
  const parts: string[] = [entry.selector];

  if (entry.object) {
    const { path, part, position, rotation, scale } = entry.object;
    parts.push(`object:${objectName(entry.object)}`);
    if (path.length > 0) parts.push(`in:${path.join(' > ')}`);
    if (part) parts.push(`part:${part}`);
    parts.push(
      `position:${position.join(',')}`,
      `rotation:${rotation.join(',')}deg`,
      `scale:${scale.join(',')}`
    );
  }

  if (entry.position) {
    parts.push(`pos:${entry.position.x},${entry.position.y}`);
  }

  if (entry.object && entry.bbox) {
    parts.push(`size:${entry.bbox.width}x${entry.bbox.height}`);
  }

  const text = entry.selectedText ?? entry.elementText;
  if (text) {
    parts.push(`text:"${text.replace(/"/g, '\\"')}"`);
  }

  if (entry.sourceFile) {
    parts.push(
      `src:${entry.sourceFile}${entry.lineNumber != null ? `:${entry.lineNumber}` : ''}`
    );
  }

  if (entry.selectors && entry.selectors.length > 1) {
    parts.push(`selectors:${entry.selectors.join(';')}`);
  }

  parts.push(`"${entry.note.replace(/"/g, '\\"')}"`);

  return parts.join(' | ');
}

export interface AnnotationSessionDisplay {
  target: string;
  note: string;
  meta?: string;
}

/** Last segment of a stored selector path — readable in session list. */
export function shortenSelectorForDisplay(selector: string): string {
  if (selector === 'area-selection') return 'Area selection';
  const parts = selector.split(' > ').filter(Boolean);
  return parts[parts.length - 1] ?? selector;
}

/** Compact session-panel row (copy payloads still use formatAnnotation). */
export function getAnnotationSessionDisplay(entry: AnnotationEntry): AnnotationSessionDisplay {
  let target: string;

  if (entry.object) {
    target = entry.object.name || entry.object.type;
  } else if (entry.selectors && entry.selectors.length > 1) {
    target = `${entry.selectors.length} elements`;
  } else if (
    entry.componentName &&
    !isRootWrapperName(entry.componentName)
  ) {
    target = entry.componentName;
  } else {
    target = shortenSelectorForDisplay(entry.selector);
  }

  const metaParts: string[] = [];
  if (entry.sourceFile) {
    metaParts.push(
      `${entry.sourceFile.split('/').pop()}${entry.lineNumber != null ? `:${entry.lineNumber}` : ''}`
    );
  }

  const text = entry.selectedText ?? entry.elementText;
  if (text) {
    const preview = text.replace(/\s+/g, ' ').trim();
    metaParts.push(preview.length > 72 ? `${preview.slice(0, 71)}…` : preview);
  }

  return {
    target,
    note: entry.note,
    meta: metaParts.length > 0 ? metaParts.join(' · ') : undefined,
  };
}

export function formatAnnotationBlock(entry: AnnotationEntry, index: number): string {
  const lines: string[] = [`### ${index}. \`${entry.selector}\``];
  lines.push(`- **note:** ${entry.note}`);

  if (entry.object) {
    const { path, part, position, rotation, scale } = entry.object;
    const within = path.length > 0 ? ` in ${path.join(' > ')}` : '';
    lines.push(`- **object:** ${objectName(entry.object)}${within}${part ? `, at its part ${part}` : ''}`);
    lines.push(
      `- **transform:** position [${position.join(', ')}] · rotation [${rotation.join(', ')}]° · scale [${scale.join(', ')}]`
    );
    if (entry.bbox) {
      const { x, y, width, height } = entry.bbox;
      lines.push(`- **on screen:** ${width}×${height} at ${x},${y}`);
    }
  }

  const text = entry.selectedText ?? entry.elementText;
  if (text) lines.push(`- **text:** ${text}`);
  if (entry.selectedText && entry.elementText && entry.selectedText !== entry.elementText) {
    lines.push(`- **element:** ${entry.elementText}`);
  }

  if (entry.selectors && entry.selectors.length > 1) {
    lines.push(`- **selectors:** ${entry.selectors.map((s) => `\`${s}\``).join(', ')}`);
  }

  if (entry.sourceFile) {
    const loc = `${entry.sourceFile}${entry.lineNumber != null ? `:${entry.lineNumber}` : ''}`;
    lines.push(`- **source:** \`${loc}\``);
  }

  if (entry.componentName) {
    lines.push(`- **component:** ${entry.componentName}`);
  }

  return lines.join('\n');
}

export function formatAllAnnotations(entries: AnnotationEntry[]): string {
  if (entries.length === 0) return '';

  const header: string[] = [`# PixelAgent Annotations (${entries.length})`, '', '---', ''];

  const body = entries.map((e, i) => formatAnnotationBlock(e, i + 1)).join('\n\n');
  return header.join('\n') + body;
}

/** Elements whose bounding box intersects a screen-space rectangle (area annotate). */
export function getElementsInArea(
  rect: { x: number; y: number; width: number; height: number },
  excludeSelector: string
): Element[] {
  const seen = new Set<Element>();
  const results: Element[] = [];

  const samplePoints: Array<[number, number]> = [
    [rect.x + rect.width / 2, rect.y + rect.height / 2],
    [rect.x + 8, rect.y + 8],
    [rect.x + rect.width - 8, rect.y + rect.height - 8],
    [rect.x + rect.width / 2, rect.y + 8],
    [rect.x + 8, rect.y + rect.height / 2],
  ];

  for (const [x, y] of samplePoints) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (!(el instanceof Element) || el.closest(excludeSelector)) continue;
      if (seen.has(el)) continue;

      const box = el.getBoundingClientRect();
      const intersects =
        box.left < rect.x + rect.width &&
        box.right > rect.x &&
        box.top < rect.y + rect.height &&
        box.bottom > rect.y;

      if (intersects) {
        seen.add(el);
        results.push(el);
      }
    }
  }

  return results;
}

export function copyToClipboard(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return Promise.reject(new Error('Clipboard API unavailable'));
}

/** Project-relative path for MCP / Apply payloads (monorepo-safe). */
export function normalizeSourcePath(fileName: string): string {
  const normalized = fileName.replace(/\\/g, '/');
  const packagesIdx = normalized.indexOf('packages/');
  if (packagesIdx >= 0) return normalized.slice(packagesIdx);
  const srcIdx = normalized.lastIndexOf('/src/');
  if (srcIdx >= 0) return normalized.slice(srcIdx + 1);
  return normalized;
}

/**
 * Attribute injected by `pixelagentSourcePlugin` (dev-only Vite plugin) on every
 * JSX opening element. Value format: `"relative/path.tsx:lineNumber"`.
 *
 * Reading this attribute is the primary source-resolution path on React 19+
 * (which removed fiber `_debugSource`). The fiber path remains as a fallback
 * for React 18 setups without the plugin.
 */
export const PIXELAGENT_SOURCE_ATTR = 'data-pa-src';

function readDomSourceAttr(element: Element): {
  sourceFile: string | null;
  lineNumber: number | null;
} {
  // Walk up from the clicked element — the nearest ancestor with the attr wins.
  // JSX text/whitespace nodes have no attr; their parent JSXOpeningElement does.
  let cursor: Element | null = element;
  while (cursor) {
    const raw = cursor.getAttribute?.(PIXELAGENT_SOURCE_ATTR);
    if (raw) {
      const colon = raw.lastIndexOf(':');
      if (colon > 0) {
        const file = raw.slice(0, colon);
        const lineRaw = raw.slice(colon + 1);
        const line = Number.parseInt(lineRaw, 10);
        if (file && Number.isFinite(line) && line > 0) {
          return { sourceFile: normalizeSourcePath(file), lineNumber: line };
        }
      }
    }
    cursor = cursor.parentElement;
  }
  return { sourceFile: null, lineNumber: null };
}

function readFiberComponentName(element: Element): string | null {
  const fiberKey = Object.keys(element).find(
    (key) => key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')
  );
  if (!fiberKey) return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let fiber: any = (element as unknown as Record<string, unknown>)[fiberKey];
  while (fiber) {
    if (typeof fiber.type === 'function' && fiber.type.name) return fiber.type.name;
    // React 19 keeps `_debugOwner` even though `_debugSource` is gone.
    if (fiber._debugOwner?.type?.name) return fiber._debugOwner.type.name;
    fiber = fiber.return;
  }
  return null;
}

export function getSourceTagName(element: Element): string {
  return (element.closest(`[${PIXELAGENT_SOURCE_ATTR}]`) ?? element).tagName.toLowerCase();
}

export function readReactSource(element: Element): {
  sourceFile: string | null;
  lineNumber: number | null;
  componentName: string | null;
} {
  // 1) Primary path — data-pa-src attribute injected by pixelagentSourcePlugin.
  //    Works on React 18 and React 19, independent of fiber internals.
  const domSource = readDomSourceAttr(element);
  if (domSource.sourceFile) {
    return {
      sourceFile: domSource.sourceFile,
      lineNumber: domSource.lineNumber,
      componentName: readFiberComponentName(element),
    };
  }

  // 2) Legacy fallback — React 18 fiber `_debugSource` (removed in React 19).
  const fiberKey = Object.keys(element).find(
    (key) => key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')
  );

  if (!fiberKey) {
    return { sourceFile: null, lineNumber: null, componentName: null };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let fiber: any = (element as unknown as Record<string, unknown>)[fiberKey];

  while (fiber) {
    const source = fiber?._debugSource ?? fiber?.type?.__source;
    if (source?.fileName) {
      return {
        sourceFile: normalizeSourcePath(source.fileName),
        lineNumber: source.lineNumber ?? null,
        componentName: typeof fiber.type === 'function' ? fiber.type.name : null,
      };
    }
    fiber = fiber.return;
  }

  // 3) No source resolved — still surface component name for agent context.
  return {
    sourceFile: null,
    lineNumber: null,
    componentName: readFiberComponentName(element),
  };
}

export function detectStylingSystem(element: Element): import('./types.js').StylingSystem {
  // `pa-*` classes are owned by PixelAgent's sidecar state writer — they
  // shouldn't flip an otherwise inline element into the global-css path on
  // subsequent Applies, since that would route normal-state edits to a
  // stylesheet that never had the rule to begin with.
  const meaningfulClasses = Array.from(element.classList).filter(
    (c) => !c.startsWith('pa-')
  );

  if (meaningfulClasses.length > 0) {
    const classes = meaningfulClasses.join(' ');
    if (TAILWIND_CLASS_RE.test(classes)) {
      return 'tailwind';
    }
    if (classes.includes('_')) {
      return 'css-modules';
    }
    return 'global-css';
  }

  if ((element as HTMLElement).style?.length > 0) {
    return 'inline';
  }

  return 'inline';
}

export type TextEditKind = 'textContent' | 'value' | 'none';

export interface EditableTextInfo {
  kind: TextEditKind;
  value: string;
}

const INLINE_TEXT_CHILD_TAGS = new Set([
  'SPAN',
  'STRONG',
  'EM',
  'B',
  'I',
  'A',
  'BR',
  'SMALL',
  'LABEL',
]);

const NON_TEXT_EDITABLE_TAGS = new Set([
  'IMG',
  'SVG',
  'VIDEO',
  'CANVAS',
  'BR',
  'HR',
  'INPUT',
  'SELECT',
  'IFRAME',
]);

/** Whether this element supports inline text editing in Edit mode */
export function getEditableTextInfo(element: Element): EditableTextInfo {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return { kind: 'value', value: element.value };
  }

  if (NON_TEXT_EDITABLE_TAGS.has(element.tagName)) {
    return { kind: 'none', value: '' };
  }

  const hasComplexChildren =
    element.childElementCount > 0 &&
    !Array.from(element.children).every((child) =>
      INLINE_TEXT_CHILD_TAGS.has(child.tagName)
    );

  if (hasComplexChildren) {
    return { kind: 'none', value: '' };
  }

  const text = (element as HTMLElement).innerText.replace(/\s+/g, ' ').trim();
  return { kind: 'textContent', value: text };
}

/** Live DOM preview for text edits */
export function setEditableTextPreview(
  element: Element,
  kind: TextEditKind,
  value: string
): void {
  if (kind === 'value') {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      element.value = value;
    }
    return;
  }
  if (kind === 'textContent') {
    (element as HTMLElement).textContent = value;
  }
}


const STATE_PSEUDO = /:(hover|focus|active|disabled)\b/;

function selectorTargets(element: Element, selectorText: string, state: ElementState): boolean {
  return selectorText.split(',').some((selector) => {
    if (state === 'normal' ? STATE_PSEUDO.test(selector) : !selector.includes(`:${state}`)) return false;
    try {
      return element.matches(selector.replace(`:${state}`, ''));
    } catch {
      return false;
    }
  });
}

/** Whether a width condition of an `@container` rule holds for the container a rule on `element` would query. */
// Note: one px or rem width comparison, optionally named; other conditions (height, and/or, style()) read as not matching, so their rules are never picked. Evaluate more of the grammar when a page needs it.
export function containerMatches(element: Element, condition: string): boolean {
  const m = condition.match(
    /^(?:([\w-]+)\s+)?\((min-width|max-width|width)\s*(:|>=|<=|>|<)\s*([\d.]+)(px|rem)\)$/
  );
  if (!m) return false;
  const [, name, feature, operator, amount, unit] = m;
  let box = element.parentElement;
  while (box) {
    const style = getComputedStyle(box);
    const type = style.getPropertyValue('container-type');
    if (type && type !== 'normal' && (!name || style.getPropertyValue('container-name').split(' ').includes(name))) break;
    box = box.parentElement;
  }
  if (!box) return false;
  const style = getComputedStyle(box);
  const width = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const limit = Number(amount) * (unit === 'rem' ? 16 : 1);
  if (feature === 'max-width' || operator === '<=') return width <= limit;
  if (operator === '<') return width < limit;
  if (operator === '>') return width > limit;
  return width >= limit;
}

export interface RuleCondition {
  media?: string;
  container?: string;
}

/**
 * Condition of the `@media` or `@container` rule that sets `property` on the
 * element at its current size, or undefined when no such rule sets it.
 */
// Note: the last such rule in source order wins, specificity and !important are not weighed; compare them if a page stacks conditional rules of different weight on one element.
export function activeCondition(
  element: Element,
  property: string,
  state: ElementState,
  ruleSelector?: string
): RuleCondition | undefined {
  let found: RuleCondition | undefined;
  const shorthand = property
    .replace(/^(row|column)-gap$/, 'gap')
    .replace(/^(padding|margin)-.*/, '$1');

  const visit = (
    rules: CSSRuleList,
    within: RuleCondition | undefined,
    targeted: boolean,
    parentSelector: string
  ) => {
    for (const rule of Array.from(rules)) {
      let inside = within;
      let hit = targeted;
      let selector = parentSelector;
      const nested = (rule as CSSGroupingRule).cssRules as CSSRuleList | undefined;
      const media = (rule as CSSMediaRule).media?.mediaText;
      if (media && nested) {
        if (!window.matchMedia(media).matches) continue;
        inside = { media };
      } else if (rule.constructor.name === 'CSSContainerRule') {
        const container = (rule as CSSConditionRule).conditionText;
        if (!containerMatches(element, container)) continue;
        inside = { container };
      }
      const { selectorText, style } = rule as CSSStyleRule;
      if (selectorText) {
        // A nested rule's selector is relative to its parent rule (`& .tile`).
        selector = parentSelector ? selectorText.replace(/&/g, `:is(${parentSelector})`) : selectorText;
        hit = ruleSelector
          ? selectorText === ruleSelector
          : selectorTargets(element, selector, state);
      }
      if (hit && inside && (style?.getPropertyValue(property) || style?.getPropertyValue(shorthand))) {
        found = inside;
      }
      if (nested) visit(nested, inside, hit, selector);
    }
  };

  for (const sheet of Array.from(element.ownerDocument.styleSheets)) {
    try {
      visit(sheet.cssRules, undefined, false, '');
    } catch {
      continue;
    }
  }
  return found;
}

/** Condition of the `@media` rule that sets `property` on the element at the current window size. */
export function activeMedia(
  element: Element,
  property: string,
  state: ElementState
): string | undefined {
  return activeCondition(element, property, state)?.media;
}

/**
 * The tightest width condition among the page's `@media` rules that matches
 * the window now, so a new override lands on a breakpoint the project already
 * uses; a condition made from the window width when none matches.
 */
// Note: a matching min-width wins over a matching max-width; ask the user if a project mixes both.
export function widthMedia(doc: Document = document): string {
  const size = (media: string) => {
    const m = media.match(/^\((min-width:|max-width:|width >=)\s*([\d.]+)(px|rem)\)$/);
    return m ? { max: m[1] === 'max-width:', px: Number(m[2]) * (m[3] === 'rem' ? 16 : 1) } : null;
  };
  const matching: string[] = [];
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      const nested = (rule as CSSGroupingRule).cssRules as CSSRuleList | undefined;
      const condition = (rule as CSSMediaRule).media?.mediaText;
      if (condition && nested && size(condition) && window.matchMedia(condition).matches) {
        matching.push(condition);
      }
      if (nested) visit(nested);
    }
  };
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      visit(sheet.cssRules);
    } catch {
      continue;
    }
  }
  const byKind = (max: boolean) =>
    matching
      .filter((m) => size(m)!.max === max)
      .sort((a, b) => (size(a)!.px - size(b)!.px) * (max ? 1 : -1))[0];
  return byKind(false) ?? byKind(true) ?? `(max-width: ${window.innerWidth}px)`;
}

/**
 * The changes grouped by the `@media` or `@container` rule each one belongs
 * to; the group outside any such rule comes first. `fallbackMedia` scopes the
 * changes no rule sets yet, for an override at one width only.
 *
 * A grid item's span belongs to the rule that gives its grid the current
 * columns, before the rule that set the old span: the span was chosen for that
 * many columns and breaks a layout with fewer.
 *
 * A variable belongs to the rule its `ruleSelector` names, and a new one is
 * defined at every width: it would have no value at the others.
 */
// Note: read when the payload is built, so resizing across a breakpoint between the edit and Apply moves the edit; record it on the change if that bites.
export function splitByMedia(
  element: Element,
  state: ElementState,
  changes: StyleChange[],
  fallbackMedia?: string
): Array<RuleCondition & { changes: StyleChange[] }> {
  const groups = new Map<string, RuleCondition & { changes: StyleChange[] }>([['', { changes: [] }]]);
  for (const change of changes) {
    const grid =
      (change.property === 'grid-column' || change.property === 'grid-row') && element.parentElement;
    const variable = change.property.startsWith('--');
    const fallback = variable && !change.oldValue ? undefined : fallbackMedia;
    const condition =
      (grid ? activeCondition(grid, 'grid-template-columns', 'normal') : undefined) ??
      activeCondition(element, change.property, state, variable ? change.ruleSelector : undefined) ??
      (fallback ? { media: fallback } : {});
    const key = condition.container ? `container ${condition.container}` : (condition.media ?? '');
    const group = groups.get(key) ?? { ...condition, changes: [] };
    group.changes.push(change);
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => group.changes.length > 0);
}
