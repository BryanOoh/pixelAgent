import { collectCustomPropNames } from './colorPresets';
import { parseLength } from './propertyControls';

/** A value a drag can land on: a spacing token, or a neighbour's value (`name` starts with "="). */
export interface SpacingToken {
  /** Source CSS custom property, e.g. "--space-lg", or a label such as "= .card". */
  name: string;
  px: number;
}

export type BandProperty = 'padding' | 'margin' | 'gap';
export type BandSide = 'top' | 'right' | 'bottom' | 'left' | 'row' | 'column';

/** One draggable strip of padding, margin or gap, in viewport coordinates. */
export interface Band {
  property: BandProperty;
  side: BandSide;
  left: number;
  top: number;
  width: number;
  height: number;
  /** The value the strip stands for; a gap strip is centred in the free space, which can be wider. */
  px: number;
}

interface Sides {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const SPACE_VAR_RE = /^--(?:space|spacing)-/;

/** `--space-*` / `--spacing-*` custom properties holding a px or rem length. */
export function parseSpacingTokens(
  vars: Record<string, string>,
  rootFontSizePx = 16
): SpacingToken[] {
  const tokens: SpacingToken[] = [];
  for (const [name, raw] of Object.entries(vars)) {
    const length = parseLength(raw);
    if (!SPACE_VAR_RE.test(name) || !length || (length.unit !== 'px' && length.unit !== 'rem')) {
      continue;
    }
    tokens.push({ name, px: length.unit === 'rem' ? length.num * rootFontSizePx : length.num });
  }
  return tokens;
}

/** Read spacing tokens from the live document's :root custom properties. */
export function readSpacingTokens(): SpacingToken[] {
  const computed = getComputedStyle(document.documentElement);
  const vars: Record<string, string> = {};
  for (const name of collectCustomPropNames(document)) {
    const value = computed.getPropertyValue(name).trim();
    if (value) vars[name] = value;
  }
  return parseSpacingTokens(vars, parseFloat(computed.fontSize) || 16);
}

/**
 * Pointer travel that grows the band. Padding grows away from the element's
 * edge; margin pushes the element (top, left) or what follows it (bottom,
 * right), so it grows down and to the right.
 */
export function axisDelta(property: BandProperty, side: BandSide, dx: number, dy: number): number {
  const vertical = side === 'top' || side === 'bottom' || side === 'row';
  const inward = property === 'padding' && (side === 'bottom' || side === 'right');
  return (vertical ? dy : dx) * (inward ? -1 : 1);
}

const NEIGHBOUR_PULL = 3;

function nearest(stops: number[], value: number): number {
  return stops.reduce((best, stop) =>
    Math.abs(stop - value) < Math.abs(best - value) ? stop : best
  );
}

interface SnapModifiers {
  /** Ignore tokens and neighbours. */
  free: boolean;
  /** 8px steps where px stepping applies. */
  shift: boolean;
}

/**
 * Turn a dragged value into the one to write: the nearest token (or 0) while
 * the value is within the token scale, otherwise whole px. A neighbour's value
 * wins when it is closer than the token, or within a few px when stepping by px.
 */
export function snapSpacing(
  raw: number,
  tokens: SpacingToken[],
  neighbours: SpacingToken[],
  { free, shift }: SnapModifiers
): { px: number; token: SpacingToken | null } {
  const value = Math.max(0, raw);
  const stops = [0, ...tokens.map((t) => t.px)];
  const onScale = !free && value <= Math.max(...stops);
  const step = shift ? 8 : 1;
  let px = onScale ? nearest(stops, value) : Math.round(value / step) * step;
  if (!free && neighbours.length > 0) {
    const near = nearest(neighbours.map((n) => n.px), value);
    const reach = onScale ? Math.abs(px - value) : NEIGHBOUR_PULL;
    if (Math.abs(near - value) <= reach) px = near;
  }
  return { px, token: [...tokens, ...neighbours].find((t) => t.px === px) ?? null };
}

/** One arrow-key step: to the next token in that direction, or by px outside the token scale. */
export function stepSpacing(
  px: number,
  direction: 1 | -1,
  tokens: SpacingToken[],
  { free, shift }: SnapModifiers
): number {
  if (!free) {
    const stops = [0, ...tokens.map((t) => t.px)].filter((stop) => (stop - px) * direction > 0);
    if (stops.length > 0) return nearest(stops, px);
  }
  return Math.max(0, px + direction * (shift ? 8 : 1));
}

/** The value to record: `var()` for a token, except for Tailwind, whose patcher maps px to a class. */
export function formatSpacing(
  px: number,
  token: SpacingToken | null,
  stylingSystem: string
): string {
  return token?.name.startsWith('--') && stylingSystem !== 'tailwind'
    ? `var(${token.name})`
    : `${px}px`;
}

export function paddingBands(
  rect: { left: number; top: number; width: number; height: number },
  border: Sides,
  padding: Sides
): Band[] {
  const left = rect.left + border.left;
  const top = rect.top + border.top;
  const width = rect.width - border.left - border.right;
  const height = rect.height - border.top - border.bottom;
  const innerTop = top + padding.top;
  const innerHeight = height - padding.top - padding.bottom;
  return [
    { property: 'padding', side: 'top', left, top, width, height: padding.top, px: padding.top },
    {
      property: 'padding',
      side: 'bottom',
      left,
      top: top + height - padding.bottom,
      width,
      height: padding.bottom,
      px: padding.bottom,
    },
    {
      property: 'padding',
      side: 'left',
      left,
      top: innerTop,
      width: padding.left,
      height: innerHeight,
      px: padding.left,
    },
    {
      property: 'padding',
      side: 'right',
      left: left + width - padding.right,
      top: innerTop,
      width: padding.right,
      height: innerHeight,
      px: padding.right,
    },
  ];
}

/** Margin bands outside the border box; a negative margin has no area but keeps its value. */
export function marginBands(
  rect: { left: number; top: number; width: number; height: number },
  margin: Sides
): Band[] {
  const size = (n: number) => Math.max(0, n);
  const { left, top, width, height } = rect;
  const band = (side: BandSide, box: Omit<Band, 'property' | 'side' | 'px'>): Band => ({
    property: 'margin',
    side,
    ...box,
    px: margin[side as keyof Sides],
  });
  return [
    band('top', { left, top: top - size(margin.top), width, height: size(margin.top) }),
    band('bottom', { left, top: top + height, width, height: size(margin.bottom) }),
    band('left', { left: left - size(margin.left), top, width: size(margin.left), height }),
    band('right', { left: left + width, top, width: size(margin.right), height }),
  ];
}

interface ChildRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * One band between each pair of neighbouring children: a column band when they
 * share a line, a row band across the content box when the second starts a new
 * line. ponytail: neighbours in DOM order only, so `order`, dense grid
 * placement and spanning cells can misplace a band; measure tracks if that shows up.
 */
export function gapBands(
  content: { left: number; width: number },
  children: ChildRect[],
  rowGap: number,
  columnGap: number
): Band[] {
  const bands: Band[] = [];
  let lineBottom = -Infinity;
  for (let i = 1; i < children.length; i++) {
    const a = children[i - 1];
    const b = children[i];
    lineBottom = Math.max(lineBottom, a.bottom);
    if (b.top < a.bottom - 1 && b.bottom > a.top + 1) {
      const from = Math.min(a.right, b.right);
      const to = Math.max(a.left, b.left);
      if (to < from - 1) continue;
      const top = Math.min(a.top, b.top);
      bands.push({
        property: 'gap',
        side: 'column',
        left: (from + to - columnGap) / 2,
        top,
        width: columnGap,
        height: Math.max(a.bottom, b.bottom) - top,
        px: columnGap,
      });
    } else {
      const from = b.top >= a.top ? lineBottom : b.bottom;
      const to = b.top >= a.top ? b.top : a.top;
      lineBottom = -Infinity;
      if (to < from - 1) continue;
      bands.push({
        property: 'gap',
        side: 'row',
        left: content.left,
        top: (from + to - rowGap) / 2,
        width: content.width,
        height: rowGap,
        px: rowGap,
      });
    }
  }
  return bands;
}
