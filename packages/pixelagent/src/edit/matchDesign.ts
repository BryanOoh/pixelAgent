import { getRelevantComputedStyles } from '@pixelagent/shared';
import { parseCssColor, rgbToHex } from './colorModel.js';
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

// ponytail: reads hex, rgb() and rgba() only, like colorModel. Named colours,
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
};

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
        rows.push({
          ...row,
          pasted: result.value,
          status: result.equal ? 'matches' : 'differs',
        });
      }
    }
  }

  return rows.sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));
}

export function readMatchContext(element: Element): MatchContext {
  const computed = getComputedStyle(element);
  const parentDisplay = element.parentElement
    ? getComputedStyle(element.parentElement).display
    : '';
  return {
    current: getRelevantComputedStyles(element),
    fontSizePx: parseFloat(computed.fontSize),
    rootFontSizePx: parseFloat(getComputedStyle(document.documentElement).fontSize),
    parentIsFlexOrGrid: /flex|grid/.test(parentDisplay),
    resolveVar: (name) => computed.getPropertyValue(name),
    supports: (property, value) => CSS.supports(property, value),
  };
}
