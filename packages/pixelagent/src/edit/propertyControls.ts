import { formatTime, parseTime } from './motion.js';

/** Parse a single px length from computed CSS (e.g. "72px"). */
export function parsePx(value: string): number | null {
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?)px$/i);
  return match ? parseFloat(match[1]) : null;
}

/** Parse opacity from "0.85" or "85%". */
export function parseOpacity(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith('%')) {
    const n = parseFloat(trimmed);
    return Number.isFinite(n) ? n / 100 : null;
  }
  const n = parseFloat(trimmed);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
}

/** True when a border-width value represents a visible stroke (uniform or single px). */
export function hasPositiveBorderWidth(value: string): boolean {
  const uniform = parseUniformPx(value);
  if (uniform !== null) return uniform > 0;
  const single = parsePx(value);
  return single !== null && single > 0;
}

/** True when all sides share the same px length (slider-safe). */
export function parseUniformPx(value: string): number | null {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;

  const parsed = parts.map((p) => parsePx(p));
  if (parsed.some((n) => n === null)) return null;
  const first = parsed[0]!;
  if (parsed.every((n) => n === first)) return first;
  return null;
}

/**
 * Parse a single numeric length with an optional unit (e.g. "240px", "50%",
 * "1.5", "1.5em"). Returns null for non-numeric values (auto, calc(), normal)
 * or multi-value shorthands.
 */
export function parseLength(value: string): { num: number; unit: string } | null {
  const match = value.trim().match(/^(-?\d*\.?\d+)([a-z%]*)$/i);
  if (!match) return null;
  const num = parseFloat(match[1]);
  if (!Number.isFinite(num)) return null;
  return { num, unit: match[2].toLowerCase() };
}

/** Fine step for relative/unitless units (line-height 1.5), 1 for absolute lengths. */
export function stepForUnit(unit: string): number {
  return unit === '' || unit === 'em' || unit === 'rem' ? 0.1 : 1;
}

/** Reformat a length to a new number, preserving its unit and a unit-appropriate precision. */
export function formatLength(currentValue: string, num: number, step?: number): string {
  const unit = parseLength(currentValue)?.unit ?? 'px';
  const rounded =
    (step ?? stepForUnit(unit)) < 1 ? Math.round(num * 10) / 10 : Math.round(num);
  return `${rounded}${unit}`;
}

export type PropControlKind = 'text' | 'opacity' | 'px' | 'uniform-px' | 'length' | 'number' | 'ms';

export interface PropControlConfig {
  kind: PropControlKind;
  min?: number;
  max?: number;
  step?: number;
}

export const PROP_CONTROLS: Record<string, PropControlConfig> = {
  padding: { kind: 'uniform-px', min: 0, max: 80, step: 1 },
  margin: { kind: 'uniform-px', min: 0, max: 80, step: 1 },
  width: { kind: 'length', min: 0 },
  height: { kind: 'length', min: 0 },
  'background-color': { kind: 'text' },
  color: { kind: 'text' },
  'font-size': { kind: 'px', min: 8, max: 128, step: 1 },
  'font-weight': { kind: 'number', min: 100, max: 900, step: 100 },
  'line-height': { kind: 'length', min: 0 },
  // Note: one 0.1 step for every unit; give em its own 0.01 step if em tracking gets typed often
  'letter-spacing': { kind: 'length', step: 0.1 },
  gap: { kind: 'uniform-px', min: 0, max: 80, step: 1 },
  'border-width': { kind: 'uniform-px', min: 0, max: 24, step: 1 },
  'border-radius': { kind: 'px', min: 0, max: 48, step: 1 },
  opacity: { kind: 'opacity', min: 0, max: 1, step: 0.01 },
  roughness: { kind: 'opacity', min: 0, max: 1, step: 0.01 },
  metalness: { kind: 'opacity', min: 0, max: 1, step: 0.01 },
  intensity: { kind: 'number', min: 0, step: 0.1 },
  emissiveIntensity: { kind: 'number', min: 0, step: 0.1 },
  'transition-duration': { kind: 'ms', min: 0, step: 10 },
  'transition-delay': { kind: 'ms', step: 10 },
  'animation-duration': { kind: 'ms', min: 0, step: 10 },
  'animation-delay': { kind: 'ms', step: 10 },
};

export function sliderValueForProperty(
  _property: string,
  cssValue: string,
  config: PropControlConfig
): number | null {
  switch (config.kind) {
    case 'opacity':
      return parseOpacity(cssValue);
    case 'px':
      return parsePx(cssValue);
    case 'uniform-px':
      return parseUniformPx(cssValue);
    case 'length':
    case 'number':
      return parseLength(cssValue)?.num ?? null;
    case 'ms':
      return parseTime(cssValue);
    default:
      return null;
  }
}

export function formatSliderValue(_property: string, num: number, config: PropControlConfig): string {
  switch (config.kind) {
    case 'opacity':
      return String(Math.round(num * 100) / 100);
    case 'px':
    case 'uniform-px':
      return `${Math.round(num)}px`;
    case 'ms':
      return formatTime(num);
    default:
      return String(num);
  }
}

export function withDefaultUnit(
  property: string,
  raw: string,
  config: PropControlConfig
): string {
  const trimmed = raw.trim();
  // Opacity shows as a percentage at rest, so a percentage or a bare number above 1 is one.
  if (config.kind === 'opacity') {
    const match = trimmed.match(/^(\d*\.?\d+)(%?)$/);
    const n = match ? Number(match[1]) : 0;
    return match && (match[2] || n > 1) ? String(Math.min(n, 100) / 100) : raw;
  }
  if (config.kind === 'ms') return /^-?\d*\.?\d+$/.test(trimmed) ? `${trimmed}ms` : raw;
  const takesPx =
    config.kind === 'px' ||
    config.kind === 'uniform-px' ||
    (config.kind === 'length' && property !== 'line-height');
  return takesPx && /^-?\d*\.?\d+$/.test(trimmed) ? `${trimmed}px` : raw;
}
