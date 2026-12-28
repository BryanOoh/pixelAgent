import { getRelevantComputedStyles } from '@pixelagent/shared';
import { parseCssColor, rgbToHex } from './colorModel.js';
import { collectCustomPropNames } from './colorPresets.js';
import { FONT_FAMILY_PRESETS, primaryFontName } from './fontFamilies.js';
import {
  PROP_CONTROLS,
  formatSliderValue,
  parseLength,
  parseOpacity,
  parsePx,
} from './propertyControls.js';
import { formatShorthand, parseShorthand } from './SpacingField';
import { normalizeTextAlign } from './styleUtils.js';

export interface Declaration {
  property: string;
  value: string;
}

export interface PastedBlock {
  /** Layer name from the selector or the comment above the declarations. */
  name: string;
  declarations: Declaration[];
}

/** Properties compared here that the Edit panel has no control for. */
export const MATCH_EXTRA_PROPERTIES = [
  'letter-spacing',
  'text-transform',
  'box-shadow',
  'flex-direction',
  'flex-wrap',
  'justify-content',
  'align-items',
] as const;

export type MatchStatus = 'differs' | 'matches' | 'skipped' | 'unsupported';

export interface MatchRow {
  property: string;
  current: string;
  /** For `differs` and `matches` rows: the value in the form the panel writes. */
  pasted: string;
  status: MatchStatus;
  note?: string;
}

export interface MatchContext {
  /** Computed values of the properties the Edit panel edits. */
  current: Record<string, string>;
  fontSizePx: number;
  rootFontSizePx: number;
  parentIsFlexOrGrid: boolean;
  /** Computed value of a custom property on the element, empty when undefined. */
  resolveVar: (name: string) => string;
  /** Custom properties visible to the element, name to value. */
  tokens: Record<string, string>;
  supports: (property: string, value: string) => boolean;
}

interface Units {
  emPx: number;
  remPx: number;
}

interface Comparison {
  equal: boolean;
  value: string;
}

type Comparer = (pasted: string, current: string, units: Units) => Comparison | null;

const PX_TOLERANCE = 0.5;
const STATUS_ORDER: MatchStatus[] = ['differs', 'matches', 'skipped', 'unsupported'];

const CANVAS_ONLY = new Set([
  'position',
  'left',
  'top',
  'right',
  'bottom',
  'flex',
  'order',
  'align-self',
  'flex-grow',
  'flex-shrink',
  'box-sizing',
]);

const BORDER_STYLES = new Set([
  'none',
  'hidden',
  'solid',
  'dashed',
  'dotted',
  'double',
  'groove',
  'ridge',
  'inset',
  'outset',
]);

const FONT_WEIGHT_NAMES: Record<string, number> = { normal: 400, bold: 700 };
const DECORATION_LINES = ['underline', 'overline', 'line-through'];
const SIDES = ['top', 'right', 'bottom', 'left'] as const;

function splitTopLevel(text: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth === 0 && separator.test(ch)) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** Declarations from pasted CSS, with or without a rule block; the last duplicate wins. */
export function parseDeclarations(css: string): Declaration[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const body = text.includes('{')
    ? Array.from(text.matchAll(/\{([^{}]*)\}/g), (m) => m[1]).join(';')
    : text;

  const found = new Map<string, string>();
  for (const part of splitTopLevel(body, /;/)) {
    const match = part.match(/^([a-z][a-z-]*)\s*:\s*([\s\S]+)$/i);
    if (!match) continue;
    const property = match[1].toLowerCase();
    found.delete(property);
    found.set(property, match[2].replace(/\s*!important$/i, '').replace(/\s+/g, ' ').trim());
  }
  return Array.from(found, ([property, value]) => ({ property, value }));
}

/**
 * Split a paste into layers. Rule blocks are one layer each. Without braces a
 * new layer starts at the first comment whose declarations repeat a property
 * the current layer already has.
 */
// Note: a second layer that shares no property with the first is merged
// into it. Split on the design tool's own layer header once its exact output
// is known.
export function parseBlocks(css: string): PastedBlock[] {
  const blocks: PastedBlock[] = [];
  const add = (name: string, body: string) => {
    const declarations = parseDeclarations(body);
    if (declarations.length > 0) blocks.push({ name: name.trim(), declarations });
  };

  if (css.includes('{')) {
    for (const [, prelude, body] of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      const comments = Array.from(prelude.matchAll(/\/\*([\s\S]*?)\*\//g), (m) => m[1]);
      const selector = prelude.replace(/\/\*[\s\S]*?\*\//g, '').trim();
      add(selector || (comments.at(-1) ?? ''), body);
    }
    return blocks;
  }

  const [head, ...parts] = css.split(/\/\*([\s\S]*?)\*\//);
  let name = '';
  let body = head;
  let headers: string[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const declarations = parseDeclarations(parts[i + 1]);
    if (declarations.length === 0) {
      headers.push(parts[i]);
      continue;
    }
    const header = headers[0] ?? parts[i];
    headers = [];
    const seen = new Set(parseDeclarations(body).map((d) => d.property));
    if (declarations.some((d) => seen.has(d.property))) {
      add(name, body);
      name = header;
      body = '';
    } else if (seen.size === 0) {
      name = header;
    }
    body += `;${parts[i + 1]}`;
  }
  add(name, body);
  return blocks;
}

function words(text: string): string[] {
  return (
    text
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .match(/[a-z0-9]{2,}/g) ?? []
  );
}

/**
 * Index of the candidate each layer name describes, -1 when none does. Each
 * candidate is used once; the first candidate (the selected element) goes to
 * the first layer nothing else claimed.
 */
export function matchBlocks(names: string[], candidates: string[]): number[] {
  const candidateWords = candidates.map((candidate) => new Set(words(candidate)));
  const pairs = names
    .flatMap((name, block) =>
      candidateWords.map((set, candidate) => ({
        block,
        candidate,
        score: words(name).filter((word) => set.has(word)).length,
      }))
    )
    .filter((pair) => pair.score > 0)
    .sort((a, b) => b.score - a.score);

  const result = names.map(() => -1);
  const used = new Set<number>();
  for (const { block, candidate } of pairs) {
    if (result[block] !== -1 || used.has(candidate)) continue;
    result[block] = candidate;
    used.add(candidate);
  }
  const unclaimed = result.indexOf(-1);
  if (!used.has(0) && unclaimed !== -1 && candidates.length > 0) result[unclaimed] = 0;
  return result;
}

/** Replace each `var(--x, fallback)` with the page's value for `--x`, else the fallback. */
export function resolveVars(value: string, lookup: (name: string) => string): string {
  const start = value.indexOf('var(');
  if (start === -1) return value.trim();

  let depth = 0;
  let end = start + 3;
  for (; end < value.length; end++) {
    if (value[end] === '(') depth++;
    else if (value[end] === ')' && --depth === 0) break;
  }
  const inner = value.slice(start + 4, end);
  const comma = inner.indexOf(',');
  const name = (comma === -1 ? inner : inner.slice(0, comma)).trim();
  const fallback = comma === -1 ? '' : inner.slice(comma + 1);
  const resolved = lookup(name).trim() || resolveVars(fallback, lookup);
  return resolveVars(value.slice(0, start) + resolved + value.slice(end + 1), lookup);
}

function toPx(value: string, { emPx, remPx }: Units): number | null {
  const length = parseLength(value);
  if (!length) return null;
  if (length.unit === 'px' || (length.unit === '' && length.num === 0)) return length.num;
  if (length.unit === 'rem') return length.num * remPx;
  if (length.unit === 'em') return length.num * emPx;
  return null;
}

function formatPx(px: number): string {
  return `${Math.round(px * 100) / 100}px`;
}

function compareLengthLists(pasted: string[], current: string[], units: Units): Comparison {
  const written = pasted.map((token) => {
    const px = toPx(token, units);
    return px === null ? token : formatPx(px);
  });
  const equal = pasted.every((token, i) => {
    const a = toPx(token, units);
    const b = toPx(current[i] ?? '', units);
    return a !== null && b !== null ? Math.abs(a - b) < PX_TOLERANCE : token === current[i];
  });
  return { equal, value: written.join(' ') };
}

const compareLength: Comparer = (pasted, current, units) =>
  compareLengthLists([pasted], [current], units);

const compareSides: Comparer = (pasted, current, units) => {
  if (pasted.includes('/')) return null;
  const expand = (value: string) => {
    const sides = parseShorthand(splitTopLevel(value, /\s/).join(' '));
    return SIDES.map((side) => sides[side]);
  };
  const { equal, value } = compareLengthLists(expand(pasted), expand(current), units);
  const [top, right, bottom, left] = value.split(' ');
  return { equal, value: formatShorthand({ top, right, bottom, left }) };
};

const compareGap: Comparer = (pasted, current, units) => {
  const expand = (value: string) => {
    const [row = '0px', column = row] = splitTopLevel(value.replace('normal', '0px'), /\s/);
    return [row, column];
  };
  const { equal, value } = compareLengthLists(expand(pasted), expand(current), units);
  const [row, column] = value.split(' ');
  return { equal, value: row === column ? row : value };
};

function readColor(value: string): { hex: string; alpha: number; css: string } | null {
  const hex8 = value.match(/^#([0-9a-f]{6})([0-9a-f]{2})$/i);
  const rgb = parseCssColor(
    hex8 ? `#${hex8[1]}` : value === 'transparent' ? 'rgba(0, 0, 0, 0)' : value
  );
  if (!rgb) return null;
  const rgba = value.match(/^rgba?\([^)]*[,/]\s*([\d.]+)\s*\)$/i);
  const fourParts = rgba !== null && value.split(/[,/]/).length === 4;
  const alpha = hex8
    ? parseInt(hex8[2], 16) / 255
    : value === 'transparent'
      ? 0
      : fourParts
        ? parseFloat(rgba[1])
        : 1;
  const hex = rgbToHex(rgb);
  return {
    hex,
    alpha,
    css:
      alpha < 1
        ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Math.round(alpha * 100) / 100})`
        : hex,
  };
}

// Note: reads hex, rgb() and rgba() only, like colorModel. Named colours,
// hsl() and oklch() show as unsupported; resolve them through the browser if
// design tools start emitting them.
const compareColor: Comparer = (pasted, current) => {
  const a = readColor(pasted);
  if (!a) return null;
  const b = readColor(current);
  return {
    equal: b !== null && a.hex === b.hex && Math.abs(a.alpha - b.alpha) < 0.005,
    value: a.css,
  };
};

const compareLineHeight: Comparer = (pasted, current, units) => {
  const length = parseLength(pasted);
  const pastedPx = !length
    ? null
    : length.unit === ''
      ? length.num * units.emPx
      : length.unit === '%'
        ? (length.num / 100) * units.emPx
        : toPx(pasted, units);
  const currentPx = parsePx(current);
  return {
    equal:
      pastedPx !== null && currentPx !== null
        ? Math.abs(pastedPx - currentPx) < PX_TOLERANCE
        : pasted === current,
    value: pasted,
  };
};

const compareFontWeight: Comparer = (pasted, current) => {
  const weight = FONT_WEIGHT_NAMES[pasted.toLowerCase()] ?? Number(pasted);
  if (!Number.isFinite(weight)) return null;
  const currentWeight = FONT_WEIGHT_NAMES[current] ?? Number(current);
  return { equal: weight === currentWeight, value: String(weight) };
};

const compareFontFamily: Comparer = (pasted, current) => {
  const primary = primaryFontName(pasted).toLowerCase();
  const preset = FONT_FAMILY_PRESETS.find(
    (p) => primaryFontName(p.value).toLowerCase() === primary
  );
  return {
    equal: primary === primaryFontName(current).toLowerCase(),
    value: preset?.value ?? pasted,
  };
};

const compareOpacity: Comparer = (pasted, current) => {
  const opacity = parseOpacity(pasted);
  if (opacity === null) return null;
  const currentOpacity = parseOpacity(current);
  return {
    equal: currentOpacity !== null && Math.abs(opacity - currentOpacity) < 0.005,
    value: formatSliderValue('opacity', opacity, PROP_CONTROLS.opacity),
  };
};

const compareTextDecoration: Comparer = (pasted, current) => {
  const lines = (value: string) =>
    DECORATION_LINES.filter((line) => value.split(/\s+/).includes(line)).join(' ') || 'none';
  return { equal: lines(pasted) === lines(current), value: lines(pasted) };
};

const compareTextAlign: Comparer = (pasted, current) => {
  const align = normalizeTextAlign(pasted);
  return { equal: align === normalizeTextAlign(current), value: align };
};

const compareKeyword: Comparer = (pasted, current) => {
  const keyword = pasted.toLowerCase();
  return { equal: keyword === current, value: keyword };
};

const compareLetterSpacing: Comparer = (pasted, current, units) => {
  const px = (value: string) => (value === 'normal' ? 0 : toPx(value, units));
  const a = px(pasted);
  const b = px(current);
  if (a === null) return null;
  return { equal: b !== null && Math.abs(a - b) < 0.05, value: formatPx(a) };
};

const keywordWithDefault =
  (initial: string): Comparer =>
  (pasted, current, units) =>
    compareKeyword(pasted, current === 'normal' ? initial : current, units);

function readShadows(value: string, units: Units): string[] | null {
  if (value === 'none') return [];
  const shadows: string[] = [];
  for (const layer of splitTopLevel(value, /,/)) {
    const lengths: number[] = [];
    let color = '';
    let inset = false;
    for (const token of splitTopLevel(layer, /\s/)) {
      const px = toPx(token, units);
      const parsed = px === null && token !== 'inset' ? readColor(token) : null;
      if (px !== null) lengths.push(Math.round(px * 10) / 10);
      else if (token === 'inset') inset = true;
      else if (parsed) color = parsed.css;
      else return null;
    }
    if (lengths.length < 2) return null;
    shadows.push([inset, color, ...lengths, 0, 0].slice(0, 6).join(' '));
  }
  return shadows;
}

const compareShadow: Comparer = (pasted, current, units) => {
  const a = readShadows(pasted, units);
  if (!a) return null;
  const b = readShadows(current, units);
  return { equal: b !== null && a.join() === b.join(), value: pasted };
};

const COMPARERS: Record<string, Comparer> = {
  'font-family': compareFontFamily,
  'font-size': compareLength,
  'font-weight': compareFontWeight,
  'font-style': compareKeyword,
  'line-height': compareLineHeight,
  'text-align': compareTextAlign,
  'text-decoration': compareTextDecoration,
  color: compareColor,
  'background-color': compareColor,
  padding: compareSides,
  margin: compareSides,
  width: compareLength,
  height: compareLength,
  gap: compareGap,
  display: compareKeyword,
  'border-width': compareSides,
  'border-style': compareKeyword,
  'border-color': compareColor,
  'border-radius': compareSides,
  opacity: compareOpacity,
  'letter-spacing': compareLetterSpacing,
  'text-transform': compareKeyword,
  'box-shadow': compareShadow,
  'flex-direction': compareKeyword,
  'flex-wrap': compareKeyword,
  'justify-content': keywordWithDefault('flex-start'),
  'align-items': keywordWithDefault('stretch'),
};

const SPACE_TOKEN = /space|spacing|gap|pad|inset/;
const COLOR_PROPERTIES = new Set(['color', 'background-color', 'border-color']);
const PER_SIDE = new Set(['padding', 'margin', 'gap', 'border-width', 'border-radius']);

// Note: a token is chosen by equal value plus a name hint, so a spacing
// token is never written for a radius. Let the reviewer pick when a project's
// token names carry no such hint.
const TOKEN_HINTS: Record<string, RegExp> = {
  color: /text|fg|ink|foreground/,
  'background-color': /bg|background|surface|fill/,
  'border-color': /border|stroke|outline/,
  'font-family': /font|family/,
  'font-size': /^(?!.*(height|leading|weight|spacing|tracking)).*(font-size|text|type|fs)/,
  'font-weight': /weight/,
  'line-height': /line-height|leading/,
  'letter-spacing': /letter|tracking/,
  padding: SPACE_TOKEN,
  margin: SPACE_TOKEN,
  gap: SPACE_TOKEN,
  'border-width': /border|stroke/,
  'border-radius': /radius|rounded|corner/,
  'box-shadow': /shadow|elevation/,
};

/** The value with each part replaced by `var(--token)` where a page token equals it. */
function withTokens(
  property: string,
  value: string,
  units: Units,
  tokens: Record<string, string>
): string {
  const hint = TOKEN_HINTS[property];
  if (!hint) return value;
  const pieces = PER_SIDE.has(property) ? splitTopLevel(value, /\s/) : [value];
  return pieces
    .map((piece) => {
      if (toPx(piece, units) === 0) return piece;
      const equal = Object.keys(tokens).filter(
        (name) => COMPARERS[property](piece, tokens[name], units)?.equal
      );
      const name =
        equal.find((candidate) => hint.test(candidate)) ??
        (COLOR_PROPERTIES.has(property) ? equal[0] : undefined);
      return name ? `var(${name})` : piece;
    })
    .join(' ');
}

/**
 * Rewrite the shorthands design tools emit into the properties the panel
 * edits. Anything else passes through under its own name.
 */
function expandInto(
  pasted: Map<string, string>,
  property: string,
  value: string,
  current: Record<string, string>
): void {
  const side = property.match(/^(padding|margin)-(top|right|bottom|left)$/);
  if (side) {
    const sides = parseShorthand(pasted.get(side[1]) ?? current[side[1]] ?? '0px');
    sides[side[2] as (typeof SIDES)[number]] = value;
    pasted.set(side[1], formatShorthand(sides));
  } else if (property === 'border') {
    for (const token of splitTopLevel(value, /\s/)) {
      if (parseLength(token)) pasted.set('border-width', token);
      else if (BORDER_STYLES.has(token.toLowerCase())) pasted.set('border-style', token);
      else pasted.set('border-color', token);
    }
  } else if (property === 'background' && readColor(value)) {
    pasted.set('background-color', value);
  } else if (property === 'text-decoration-line') {
    pasted.set('text-decoration', value);
  } else {
    pasted.set(property, value);
  }
}

function isKnownProperty(property: string): boolean {
  return (
    property in COMPARERS ||
    CANVAS_ONLY.has(property) ||
    /^(border|background|text-decoration-line|(padding|margin)-(top|right|bottom|left))$/.test(
      property
    )
  );
}

/** True when the text holds at least one declaration this feature can act on or explain. */
export function isMatchable(css: string): boolean {
  return parseDeclarations(css).some(({ property }) => isKnownProperty(property));
}

/** One row per pasted property, differing rows first. */
export function diffDeclarations(declarations: Declaration[], ctx: MatchContext): MatchRow[] {
  const rows: MatchRow[] = [];
  const pasted = new Map<string, string>();

  for (const { property, value } of declarations) {
    const resolved = resolveVars(value, ctx.resolveVar);
    if (resolved) {
      expandInto(pasted, property, resolved, ctx.current);
    } else {
      rows.push({
        property,
        current: ctx.current[property] ?? '',
        pasted: value,
        status: 'unsupported',
        note: 'Variable is not defined on this page',
      });
    }
  }

  const remPx = ctx.rootFontSizePx;
  const emPx =
    toPx(pasted.get('font-size') ?? '', { emPx: ctx.fontSizePx, remPx }) ?? ctx.fontSizePx;
  const units: Units = { emPx, remPx };

  for (const [property, value] of pasted) {
    const current = ctx.current[property] ?? '';
    const row = { property, current, pasted: value };
    const compare = COMPARERS[property];

    if (CANVAS_ONLY.has(property)) {
      rows.push({ ...row, status: 'skipped', note: 'Position in the design canvas' });
    } else if (
      (property === 'width' || property === 'height') &&
      ctx.parentIsFlexOrGrid &&
      toPx(value, units) !== null
    ) {
      rows.push({
        ...row,
        status: 'skipped',
        note: 'Fixed size from the design; the parent is flex or grid',
      });
    } else if (!compare) {
      rows.push({ ...row, status: 'unsupported', note: 'Not editable in the Edit panel' });
    } else {
      const result = compare(value, current, units);
      if (!result || !ctx.supports(property, result.value)) {
        rows.push({ ...row, status: 'unsupported', note: 'Value not understood' });
      } else {
        const written = result.equal
          ? result.value
          : withTokens(property, result.value, units, ctx.tokens);
        rows.push({
          ...row,
          pasted: written,
          status: result.equal ? 'matches' : 'differs',
          ...(written === result.value ? {} : { note: `Token for ${result.value}` }),
        });
      }
    }
  }

  return rows.sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));
}

export function readMatchContext(
  element: Element,
  tokenNames: Iterable<string> = collectCustomPropNames(document)
): MatchContext {
  const computed = getComputedStyle(element);
  const current = getRelevantComputedStyles(element);
  for (const property of MATCH_EXTRA_PROPERTIES) {
    current[property] = computed.getPropertyValue(property);
  }
  const tokens: Record<string, string> = {};
  for (const name of tokenNames) {
    const value = computed.getPropertyValue(name).trim();
    if (value) tokens[name] = value;
  }
  const parentDisplay = element.parentElement
    ? getComputedStyle(element.parentElement).display
    : '';
  return {
    current,
    fontSizePx: parseFloat(computed.fontSize),
    rootFontSizePx: parseFloat(getComputedStyle(document.documentElement).fontSize),
    parentIsFlexOrGrid: /flex|grid/.test(parentDisplay),
    resolveVar: (name) => computed.getPropertyValue(name),
    tokens,
    supports: (property, value) => CSS.supports(property, value),
  };
}
