/**
 * Tailwind utility-class patcher.
 *
 * Maps a CSS property + value pair to a Tailwind utility class, then rewrites
 * the className attribute on the source line. Snaps to the default Tailwind
 * scale when the value matches a known step; falls back to arbitrary-value
 * syntax (e.g. `p-[13px]`) otherwise.
 *
 * MVP scope:
 *   - className must be a literal string ("p-4 bg-blue-500"), not a template
 *     literal or `cn()` call. Complex forms emit a warning instead of patching.
 *   - One utility per property assumed (no `p-4 px-2` reconciliation).
 */

import type { StyleChange } from '@pixelagent/shared';
import {
  prefixTailwindUtility,
  stripBreakpoints,
  tailwindBreakpoint,
  stripTailwindVariants,
  tailwindClassMatchesContext,
  type PatchContext,
} from './patch-context.js';

interface PropertyMeta {
  prefix: string;
  scale:
    | 'spacing'
    | 'fontSize'
    | 'radius'
    | 'opacity'
    | 'color'
    | 'fontWeight'
    | 'lineHeight'
    | 'position'
    | 'time'
    | 'easing'
    | 'span'
    | 'arbitrary';
  /** Type hint for an arbitrary value where the prefix is shared, e.g. `bg-[position:…]`. */
  hint?: string;
}

const PROPERTY_MAP: Record<string, PropertyMeta> = {
  padding: { prefix: 'p', scale: 'spacing' },
  'padding-top': { prefix: 'pt', scale: 'spacing' },
  'padding-right': { prefix: 'pr', scale: 'spacing' },
  'padding-bottom': { prefix: 'pb', scale: 'spacing' },
  'padding-left': { prefix: 'pl', scale: 'spacing' },
  margin: { prefix: 'm', scale: 'spacing' },
  'margin-top': { prefix: 'mt', scale: 'spacing' },
  'margin-right': { prefix: 'mr', scale: 'spacing' },
  'margin-bottom': { prefix: 'mb', scale: 'spacing' },
  'margin-left': { prefix: 'ml', scale: 'spacing' },
  width: { prefix: 'w', scale: 'spacing' },
  height: { prefix: 'h', scale: 'spacing' },
  'min-height': { prefix: 'min-h', scale: 'arbitrary' },
  'max-width': { prefix: 'max-w', scale: 'arbitrary' },
  'flex-basis': { prefix: 'basis', scale: 'spacing' },
  'flex-grow': { prefix: 'grow', scale: 'arbitrary' },
  gap: { prefix: 'gap', scale: 'spacing' },
  'row-gap': { prefix: 'gap-y', scale: 'spacing' },
  'column-gap': { prefix: 'gap-x', scale: 'spacing' },

  'font-size': { prefix: 'text', scale: 'fontSize' },
  'font-weight': { prefix: 'font', scale: 'fontWeight' },
  'line-height': { prefix: 'leading', scale: 'lineHeight' },
  'letter-spacing': { prefix: 'tracking', scale: 'arbitrary' },

  'border-radius': { prefix: 'rounded', scale: 'radius' },
  opacity: { prefix: 'opacity', scale: 'opacity' },

  color: { prefix: 'text', scale: 'color' },
  'background-color': { prefix: 'bg', scale: 'color' },
  'border-color': { prefix: 'border', scale: 'color' },

  'transition-duration': { prefix: 'duration', scale: 'time' },
  'transition-delay': { prefix: 'delay', scale: 'time' },
  'transition-timing-function': { prefix: 'ease', scale: 'easing' },
  'object-position': { prefix: 'object', scale: 'position' },
  'grid-column': { prefix: 'col', scale: 'span' },
  'grid-row': { prefix: 'row', scale: 'span' },
  'background-position': { prefix: 'bg', scale: 'position', hint: 'position:' },
};

const TIME_STEPS = new Set([0, 75, 100, 150, 200, 300, 500, 700, 1000]);

const SPACING_SCALE: Record<string, string> = {
  '0': '0',
  '0px': '0',
  '1px': 'px',
  '2px': '0.5',
  '0.125rem': '0.5',
  '4px': '1',
  '0.25rem': '1',
  '6px': '1.5',
  '0.375rem': '1.5',
  '8px': '2',
  '0.5rem': '2',
  '10px': '2.5',
  '0.625rem': '2.5',
  '12px': '3',
  '0.75rem': '3',
  '14px': '3.5',
  '0.875rem': '3.5',
  '16px': '4',
  '1rem': '4',
  '20px': '5',
  '1.25rem': '5',
  '24px': '6',
  '1.5rem': '6',
  '28px': '7',
  '1.75rem': '7',
  '32px': '8',
  '2rem': '8',
  '40px': '10',
  '2.5rem': '10',
  '48px': '12',
  '3rem': '12',
  '64px': '16',
  '4rem': '16',
  '80px': '20',
  '96px': '24',
  '128px': '32',
};

const FONT_SIZE_SCALE: Record<string, string> = {
  '12px': 'xs',
  '0.75rem': 'xs',
  '14px': 'sm',
  '0.875rem': 'sm',
  '16px': 'base',
  '1rem': 'base',
  '18px': 'lg',
  '1.125rem': 'lg',
  '20px': 'xl',
  '1.25rem': 'xl',
  '24px': '2xl',
  '1.5rem': '2xl',
  '30px': '3xl',
  '1.875rem': '3xl',
  '36px': '4xl',
  '2.25rem': '4xl',
  '48px': '5xl',
  '3rem': '5xl',
  '60px': '6xl',
  '3.75rem': '6xl',
};

const RADIUS_SCALE: Record<string, string> = {
  '0': 'none',
  '0px': 'none',
  '2px': 'sm',
  '0.125rem': 'sm',
  '4px': '',
  '0.25rem': '',
  '6px': 'md',
  '0.375rem': 'md',
  '8px': 'lg',
  '0.5rem': 'lg',
  '12px': 'xl',
  '0.75rem': 'xl',
  '16px': '2xl',
  '1rem': '2xl',
  '24px': '3xl',
  '1.5rem': '3xl',
  '9999px': 'full',
  '999px': 'full',
};

const FONT_WEIGHT_SCALE: Record<string, string> = {
  '100': 'thin',
  '200': 'extralight',
  '300': 'light',
  '400': 'normal',
  '500': 'medium',
  '600': 'semibold',
  '700': 'bold',
  '800': 'extrabold',
  '900': 'black',
};

const LINE_HEIGHT_SCALE: Record<string, string> = {
  '1': 'none',
  '1.25': 'tight',
  '1.375': 'snug',
  '1.5': 'normal',
  '1.625': 'relaxed',
  '2': 'loose',
};

const POSITION_SCALE: Record<string, string> = {
  '50%50%': 'center',
  '50%0%': 'top',
  '50%100%': 'bottom',
  '0%50%': 'left',
  '100%50%': 'right',
  '0%0%': 'left-top',
  '0%100%': 'left-bottom',
  '100%0%': 'right-top',
  '100%100%': 'right-bottom',
};

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '');
}

function lookupScale(scale: PropertyMeta['scale'], value: string): string | null {
  const v = normalize(value);
  switch (scale) {
    case 'spacing':
      return SPACING_SCALE[v] ?? null;
    case 'fontSize':
      return FONT_SIZE_SCALE[v] ?? null;
    case 'radius':
      return RADIUS_SCALE[v] ?? null;
    case 'fontWeight':
      return FONT_WEIGHT_SCALE[v] ?? null;
    case 'lineHeight':
      return LINE_HEIGHT_SCALE[v] ?? null;
    case 'opacity': {
      const num = Number(v);
      if (!Number.isFinite(num)) return null;
      const pct = Math.round(num * 100);
      // Tailwind opacity scale steps every 5
      if (pct % 5 === 0 && pct >= 0 && pct <= 100) return String(pct);
      return null;
    }
    case 'position':
      return POSITION_SCALE[v] ?? null;
    case 'color':
      return null; // always use arbitrary value for colors
    case 'time': {
      const m = v.match(/^([\d.]+)(ms|s)$/);
      const ms = m ? Number(m[1]) * (m[2] === 's' ? 1000 : 1) : NaN;
      return TIME_STEPS.has(ms) ? String(ms) : null;
    }
    case 'easing':
      return v === 'linear' ? 'linear' : null;
    case 'span': {
      if (v === 'auto') return 'auto';
      const count = value.trim().match(/^span\s+(\d+)$/)?.[1];
      return count ? `span-${count}` : null;
    }
    case 'arbitrary':
      return null;
  }
}

export function toTailwindClass(property: string, value: string): string | null {
  const meta = PROPERTY_MAP[property];
  if (!meta) return null;

  const items = new Set(value.split(/,(?![^(]*\))/).map((item) => item.trim()));
  const single = items.size === 1 ? [...items][0] : value;
  const scaled = lookupScale(meta.scale, single);
  if (scaled !== null) {
    return scaled === '' ? meta.prefix : `${meta.prefix}-${scaled}`;
  }

  // Arbitrary value fallback: bg-[#fff], p-[13px], text-[2.1rem]
  const arbValue = single.trim().replace(/\s+/g, '_');
  const hint = meta.hint ?? (meta.scale === 'color' && arbValue.startsWith('var(') ? 'color:' : '');
  return `${meta.prefix}-[${hint}${arbValue}]`;
}

const FONT_SIZE_TOKENS = new Set([
  'xs', 'sm', 'base', 'lg', 'xl',
  '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl',
]);

const RADIUS_TOKENS = new Set([
  'none', 'sm', '', 'md', 'lg', 'xl', '2xl', '3xl', 'full',
]);

const FONT_WEIGHT_TOKENS = new Set([
  'thin', 'extralight', 'light', 'normal', 'medium',
  'semibold', 'bold', 'extrabold', 'black',
]);

const LINE_HEIGHT_TOKENS = new Set([
  'none', 'tight', 'snug', 'normal', 'relaxed', 'loose',
]);

const SIZE_KEYWORDS = new Set([
  'auto', 'full', 'screen', 'min', 'max', 'fit',
  'px', '0',
]);

/**
 * One-word utilities that share a colour prefix but set something else. A
 * custom theme colour (`bg-primary`) is also one word, so these are listed
 * and every other word counts as a colour.
 */
const NON_COLOR_WORDS: Record<string, Set<string>> = {
  bg: new Set([
    'center', 'top', 'bottom', 'left', 'right',
    'cover', 'contain', 'auto',
    'fixed', 'local', 'scroll',
    'repeat', 'none', 'linear', 'radial', 'conic',
  ]),
  text: new Set([
    'left', 'center', 'right', 'justify', 'start', 'end',
    'wrap', 'nowrap', 'balance', 'pretty', 'ellipsis', 'clip',
  ]),
  border: new Set([
    'solid', 'dashed', 'dotted', 'double', 'hidden', 'none',
    'collapse', 'separate',
    't', 'r', 'b', 'l', 'x', 'y', 's', 'e',
  ]),
};

/**
 * Should a given Tailwind class be removed when patching `property`?
 * Precise per-property matchers so e.g. patching `font-size` doesn't strip
 * `text-blue-500` (a color utility that shares the `text-` prefix).
 */
function shouldRemove(cls: string, property: string): boolean {
  const colorClass = (prefix: string): boolean => {
    const m = cls.match(new RegExp(`^${prefix}-(.+)$`));
    if (!m) return false;
    if (FONT_SIZE_TOKENS.has(m[1])) return false; // ambiguity guard
    if (/^\[[^\]]+\]$/.test(m[1])) {
      // Arbitrary value: classify as color only if it doesn't look like a length
      const arb = m[1].slice(1, -1);
      return !/(px|rem|em|%|vh|vw)$/.test(arb);
    }
    const word = /^([a-z]+)(-\d+)?$/.exec(m[1])?.[1]; // red-500, white, current
    return word !== undefined && !NON_COLOR_WORDS[prefix].has(word);
  };

  const spacingClass = (prefix: string): boolean => {
    const m = cls.match(new RegExp(`^${prefix}-(.+)$`));
    if (!m) return false;
    if (SIZE_KEYWORDS.has(m[1])) return true;
    if (/^\d+(\.\d+)?$/.test(m[1])) return true;
    if (/^\[[^\]]+\]$/.test(m[1])) return true;
    return false;
  };

  switch (property) {
    case 'padding': return spacingClass('p');
    case 'padding-top': return spacingClass('pt');
    case 'padding-right': return spacingClass('pr');
    case 'padding-bottom': return spacingClass('pb');
    case 'padding-left': return spacingClass('pl');
    case 'margin': return spacingClass('m');
    case 'margin-top': return spacingClass('mt');
    case 'margin-right': return spacingClass('mr');
    case 'margin-bottom': return spacingClass('mb');
    case 'margin-left': return spacingClass('ml');
    case 'width': return spacingClass('w');
    case 'height': return spacingClass('h');
    case 'min-height': return /^min-h-/.test(cls);
    case 'max-width': return /^max-w-/.test(cls);
    case 'flex-basis': return /^basis-/.test(cls);
    case 'flex-grow': return /^grow(-|$)/.test(cls);
    case 'gap': return spacingClass('gap');
    case 'row-gap': return spacingClass('gap-y');
    case 'column-gap': return spacingClass('gap-x');

    case 'font-size': {
      const m = cls.match(/^text-(.+)$/);
      if (!m) return false;
      if (FONT_SIZE_TOKENS.has(m[1])) return true;
      if (/^\[[\d.]+(px|rem|em|%)\]$/.test(m[1])) return true;
      return false;
    }
    case 'font-weight': {
      const m = cls.match(/^font-(.+)$/);
      if (!m) return false;
      if (FONT_WEIGHT_TOKENS.has(m[1])) return true;
      if (/^\d+$/.test(m[1])) return true;
      if (/^\[[^\]]+\]$/.test(m[1])) return true;
      return false;
    }
    case 'line-height': {
      const m = cls.match(/^leading-(.+)$/);
      if (!m) return false;
      if (LINE_HEIGHT_TOKENS.has(m[1])) return true;
      if (/^\d+(\.\d+)?$/.test(m[1])) return true;
      if (/^\[[^\]]+\]$/.test(m[1])) return true;
      return false;
    }
    case 'border-radius': {
      if (cls === 'rounded') return true;
      const m = cls.match(/^rounded-(.+)$/);
      if (!m) return false;
      if (RADIUS_TOKENS.has(m[1])) return true;
      if (/^\[[^\]]+\]$/.test(m[1])) return true;
      return false;
    }
    case 'opacity': {
      const m = cls.match(/^opacity-(.+)$/);
      if (!m) return false;
      if (/^\d+$/.test(m[1])) return true;
      if (/^\[[^\]]+\]$/.test(m[1])) return true;
      return false;
    }
    case 'transition-duration': return /^duration-(\d+|initial|\[.+\])$/.test(cls);
    case 'transition-delay': return /^delay-(\d+|\[.+\])$/.test(cls);
    case 'transition-timing-function':
      return /^ease-(linear|in|out|in-out|initial|\[.+\])$/.test(cls);
    case 'color': return colorClass('text');
    case 'background-color': return colorClass('bg');
    case 'border-color': return colorClass('border');
    case 'grid-column': return /^col-(auto|span-(\d+|full|\[.+\])|\[.+\])$/.test(cls);
    case 'grid-row': return /^row-(auto|span-(\d+|full|\[.+\])|\[.+\])$/.test(cls);
    case 'object-position':
      // object-cover, object-contain and the other object-fit utilities stay.
      return /^object-(\[[^\]]+\]|(left|right|top|bottom|center)(-(left|right|top|bottom))?)$/.test(cls);
    case 'background-position':
      return /^bg-(\[position:[^\]]+\]|position-\[[^\]]+\]|(left|right|top|bottom|center)(-(left|right|top|bottom))?)$/.test(cls);
    default: return false;
  }
}

export interface TailwindPatchResult {
  line: string;
  changed: boolean;
  warning?: string;
}

/**
 * Replace utilities matching `change.property`'s Tailwind footprint on `line`,
 * inserting the new utility for `newValue`. Leaves all other classes alone.
 */
export function patchTailwindLine(
  line: string,
  change: StyleChange,
  ctx?: PatchContext
): TailwindPatchResult {
  if (!PROPERTY_MAP[change.property]) {
    return {
      line,
      changed: false,
      warning: `STYLING_AMBIGUOUS: No Tailwind mapping for "${change.property}"`,
    };
  }

  if (ctx?.container) {
    return {
      line,
      changed: false,
      warning: `STYLING_AMBIGUOUS: No Tailwind variant for @container ${ctx.container}`,
    };
  }

  if (ctx?.media && !tailwindBreakpoint(ctx.media)) {
    return {
      line,
      changed: false,
      warning: `STYLING_AMBIGUOUS: No Tailwind breakpoint for @media ${ctx.media}`,
    };
  }

  const baseClass = toTailwindClass(change.property, change.newValue);
  if (!baseClass) {
    return {
      line,
      changed: false,
      warning: `STYLING_AMBIGUOUS: Could not compute Tailwind class for ${change.property}: ${change.newValue}`,
    };
  }

  // Find className= or class= with literal string value (single OR double quoted).
  const literalRegex = /\b(className|class)\s*=\s*(["'])([^"']*)\2/;
  const literalMatch = line.match(literalRegex);

  if (!literalMatch) {
    if (/\b(className|class)\s*=\s*\{/.test(line)) {
      return {
        line,
        changed: false,
        warning: `STYLING_AMBIGUOUS: className uses a JS expression; literal string patcher cannot edit it safely`,
      };
    }
    return {
      line,
      changed: false,
      warning: `STYLING_AMBIGUOUS: No className attribute on line`,
    };
  }

  const [, attr, quote, classStr] = literalMatch;
  const classes = classStr.split(/\s+/).filter(Boolean);
  const patchCtx = ctx ?? { state: 'normal', targetScope: 'all-instances' };
  const newClass = prefixTailwindUtility(baseClass, patchCtx);
  const startClass =
    PROPERTY_MAP[change.property].scale === 'span' && /^\d+ \//.test(change.newValue)
      ? `${PROPERTY_MAP[change.property].prefix}-start-`
      : null;
  const filtered = classes.filter((c) => {
    if (ctx && !tailwindClassMatchesContext(c, patchCtx)) {
      return true;
    }
    const utility = stripTailwindVariants(c);
    if (startClass && utility.startsWith(startClass)) return false;
    return !shouldRemove(utility, change.property);
  });
  filtered.push(newClass);

  const atBreakpoint = classes.filter(
    (c) =>
      stripBreakpoints(c) !== c &&
      tailwindClassMatchesContext(stripBreakpoints(c), patchCtx) &&
      shouldRemove(stripTailwindVariants(c), change.property)
  );

  const newClassStr = filtered.join(' ');
  return {
    line: line.replace(
      literalRegex,
      `${attr}=${quote}${newClassStr}${quote}`
    ),
    changed: true,
    ...(atBreakpoint.length > 0
      ? {
          warning: `${atBreakpoint.join(' ')} also sets ${change.property} at its breakpoint and was left as it is; ${newClass} applies below it`,
        }
      : null),
  };
}

function variantPrefix(cls: string): string {
  let depth = 0;
  let end = 0;
  for (let i = 0; i < cls.length; i++) {
    if (cls[i] === '[') depth++;
    if (cls[i] === ']') depth--;
    if (cls[i] === ':' && depth === 0) end = i + 1;
  }
  return cls.slice(0, end);
}

/**
 * Rewrite the utility for `change.property` where it stands on `line`, keeping
 * its variant prefix. With `change.ruleSelector` (a compiled variant rule such
 * as the one from `group-hover:opacity-100`) only the utilities that rule came
 * from are considered; without it, only utilities with no variant.
 */
export function replaceTailwindUtility(line: string, change: StyleChange): TailwindPatchResult {
  const literalRegex = /\b(className|class)\s*=\s*(["'])([^"']*)\2/;
  const literalMatch = line.match(literalRegex);
  // Note: dropping backslashes undoes Tailwind's escaping except hex escapes (a class starting with a digit); decode those if such a variant class shows up.
  const selector = (change.ruleSelector ?? '').replace(/\\/g, '');
  const classes = literalMatch ? literalMatch[3].split(/\s+/).filter(Boolean) : [];
  const sources = classes.filter((c) =>
    change.ruleSelector ? variantPrefix(c) && selector.includes(`.${c}`) : !variantPrefix(c)
  );
  if (!literalMatch || (change.ruleSelector && sources.length === 0)) {
    return {
      line,
      changed: false,
      warning: `STYLING_AMBIGUOUS: No literal className to rewrite for ${change.ruleSelector ?? change.property}`,
    };
  }

  const [, attr, quote] = literalMatch;
  const utility = (c: string) => c.slice(variantPrefix(c).length);
  const replaced = sources.find((c) => shouldRemove(utility(c), change.property));
  const prefix = variantPrefix(replaced ?? sources[0] ?? '');
  const value = change.newValue.trim().replace(/\s+/g, '_');
  const next = `${prefix}${toTailwindClass(change.property, change.newValue) ?? `[${change.property}:${value}]`}`;
  const arbitrary = `${prefix}[${change.property}:`;
  const kept = classes.filter((c) => c !== replaced && !c.startsWith(arbitrary));
  kept.splice(replaced ? classes.indexOf(replaced) : kept.length, 0, next);

  return {
    line: line.replace(literalRegex, `${attr}=${quote}${kept.join(' ')}${quote}`),
    changed: true,
  };
}
