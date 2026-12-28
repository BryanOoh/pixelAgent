import { collectCustomPropNames, readColorPresets } from '../edit/colorPresets';
import { parseLength } from '../edit/propertyControls';
import { readTypographyPresets } from '../edit/typographyPresets';
import type { LintToken, LintTokens } from './lintRules';

const LENGTH_VAR_RE = /^--(space|spacing|radius|rounded)-(.+)$/;

/**
 * Derive spacing and radius tokens from a flat map of resolved CSS custom
 * properties: `--space-*` / `--spacing-*` and `--radius-*` / `--rounded-*`
 * whose value is a px or rem length. Anything else (`calc()`, `clamp()`,
 * percentages) is ignored.
 */
export function parseLengthTokens(
  vars: Record<string, string>,
  rootFontSizePx = 16
): Pick<LintTokens, 'space' | 'radius'> {
  const tokens: Pick<LintTokens, 'space' | 'radius'> = { space: [], radius: [] };
  for (const [varName, raw] of Object.entries(vars)) {
    const match = varName.match(LENGTH_VAR_RE);
    const length = parseLength(raw);
    if (!match || !length || (length.unit !== 'px' && length.unit !== 'rem')) continue;

    const [, prefix, key] = match;
    const px = length.unit === 'rem' ? length.num * rootFontSizePx : length.num;
    const token: LintToken = {
      name: `${prefix[0].toUpperCase()}${prefix.slice(1)} ${key}`,
      varName,
      value: `${Math.round(px * 100) / 100}px`,
    };
    tokens[prefix === 'space' || prefix === 'spacing' ? 'space' : 'radius'].push(token);
  }
  return tokens;
}

/** Every token the live document declares on `:root`, by the kind the lint compares against. */
export function readLintTokens(): LintTokens {
  const computed = getComputedStyle(document.documentElement);
  const vars: Record<string, string> = {};
  for (const name of collectCustomPropNames(document)) {
    const value = computed.getPropertyValue(name).trim();
    if (value) vars[name] = value;
  }

  return {
    color: readColorPresets().map(({ name, varName, value }) => ({ name, varName, value })),
    text: readTypographyPresets().map(({ label, varName, fontSize }) => ({
      name: label,
      varName,
      value: fontSize,
    })),
    ...parseLengthTokens(vars, parseFloat(computed.fontSize) || 16),
  };
}
