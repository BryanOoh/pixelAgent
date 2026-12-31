import type { ElementState, StyleChange } from '@pixelagent/shared';
import { colorLabel, parseCssColor } from '../edit/colorModel';
import { parseLength } from '../edit/propertyControls';

export type TokenKind = 'color' | 'text' | 'space' | 'radius';

export interface LintToken {
  /** Display name, e.g. "Ink". */
  name: string;
  /** Source CSS custom property, e.g. "--color-ink". */
  varName: string;
  /** A colour, or a length in px. */
  value: string;
}

export type LintTokens = Record<TokenKind, LintToken[]>;

/** One computed value read from one element. `label` is the name a finding groups under. */
export interface StyleSample<E> {
  element: E;
  label: string;
  /** The CSS property the value was read from, e.g. "padding-top". */
  property: string;
  kind: TokenKind;
  value: string;
}

export interface TokenFinding<E> {
  label: string;
  value: string;
  token: LintToken;
  elements: E[];
  /** Per element, the changes that put the token in place of the near-miss. */
  changes: Map<E, StyleChange[]>;
}

export interface SiblingSample<E> {
  element: E;
  tag: string;
  classes: string;
  /** Each `property` is compared on its own; findings merge under `label`. */
  values: Array<{ property: string; label: string; value: string }>;
}

export interface SiblingFinding<E> {
  label: string;
  value: string;
  majority: string;
  elements: E[];
}

const COLOR_TOLERANCE = 6;
const LENGTH_TOLERANCE = 2;
const LENGTH_SHARE = 0.2;
const SAME_LENGTH = 0.05;

export function alphaOf(color: string): number {
  const match = color.match(/^\s*rgba\([^)]*,\s*([\d.]+)\s*\)/i);
  return match ? parseFloat(match[1]) : 1;
}

/** `rgb(26, 26, 28)` → `#1A1A1C`, `13.3333px` → `13.33px`; anything else as given. */
export function displayValue(value: string): string {
  if (parseCssColor(value)) return colorLabel(value);
  const length = parseLength(value);
  return length ? `${Math.round(length.num * 100) / 100}${length.unit}` : value;
}

/**
 * The token `color` was probably meant to be: the nearest one with the same
 * alpha and every RGB channel within 6, among those `fits` lets through. Null
 * when the colour equals any token or is near none.
 */
export function nearColorToken(
  color: string,
  tokens: LintToken[],
  fits: (token: LintToken) => boolean = () => true
): LintToken | null {
  const rgb = parseCssColor(color);
  if (!rgb) return null;
  const alpha = alphaOf(color);

  let best: LintToken | null = null;
  let bestDistance = Infinity;
  for (const token of tokens) {
    const other = parseCssColor(token.value);
    if (!other || Math.abs(alphaOf(token.value) - alpha) > 0.005) continue;
    const diffs = [rgb.r - other.r, rgb.g - other.g, rgb.b - other.b].map(Math.abs);
    const distance = diffs[0] + diffs[1] + diffs[2];
    if (distance === 0) return null;
    if (Math.max(...diffs) <= COLOR_TOLERANCE && distance < bestDistance && fits(token)) {
      best = token;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * The token a px `length` was probably meant to be: the nearest one within
 * 2px and never further than a fifth of the token, so 6px is its own step
 * beside 4px. Null when the length is 0, equals a token, is near none or sits
 * midway between its two nearest.
 */
export function nearLengthToken(length: string, tokens: LintToken[]): LintToken | null {
  const parsed = parseLength(length);
  if (!parsed || parsed.unit !== 'px' || parsed.num === 0) return null;

  let best: LintToken | null = null;
  let bestDistance = Infinity;
  let nearestDistance = Infinity;
  let midway = false;
  for (const token of tokens) {
    const other = parseLength(token.value);
    if (!other) continue;
    const distance = Math.abs(parsed.num - other.num);
    if (distance < SAME_LENGTH) return null;
    midway = Math.abs(distance - nearestDistance) < SAME_LENGTH || (midway && distance > nearestDistance);
    nearestDistance = Math.min(nearestDistance, distance);
    if (distance <= Math.min(LENGTH_TOLERANCE, other.num * LENGTH_SHARE) && distance < bestDistance) {
      best = token;
      bestDistance = distance;
    }
  }
  return midway ? null : best;
}

const SIDES = ['top', 'right', 'bottom', 'left'];
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];

const SHORTHANDS: Record<string, string[]> = {
  gap: ['row-gap', 'column-gap'],
  padding: SIDES.map((side) => `padding-${side}`),
  'border-color': SIDES.map((side) => `border-${side}-color`),
  'border-radius': CORNERS.map((corner) => `border-${corner}-radius`),
};

/** One shorthand change where a finding covers every longhand of it, so the source keeps one declaration. */
function collapse(changes: StyleChange[]): StyleChange[] {
  for (const [shorthand, longhands] of Object.entries(SHORTHANDS)) {
    if (longhands.every((property) => changes.some((change) => change.property === property))) {
      return [
        { ...changes[0], property: shorthand },
        ...changes.filter((change) => !longhands.includes(change.property)),
      ];
    }
  }
  return changes;
}

const TOKEN_ROLES: Array<[label: string, name: RegExp]> = [
  ['border-color', /border|stroke|outline|divider/i],
  ['background-color', /bg|background|surface/i],
  ['color', /fg|text|ink|foreground/i],
];

/** Where a colour token's name says one thing it paints (a border, a background, text), only that property is held to it. */
function paints(token: LintToken, label: string): boolean {
  const roles = TOKEN_ROLES.filter(([, name]) => name.test(token.varName));
  return roles.length !== 1 || roles[0][0] === label;
}

/** Near-misses grouped by (label, value, suggested token), largest group first. */
export function lintTokens<E>(samples: StyleSample<E>[], tokens: LintTokens): TokenFinding<E>[] {
  const groups = new Map<string, TokenFinding<E>>();
  for (const sample of samples) {
    const token =
      sample.kind === 'color'
        ? nearColorToken(sample.value, tokens.color, (candidate) => paints(candidate, sample.label))
        : nearLengthToken(sample.value, tokens[sample.kind]);
    if (!token) continue;
    const value = displayValue(sample.value);
    const key = `${sample.label}|${value}|${token.varName}`;
    const group = groups.get(key) ?? {
      label: sample.label,
      value,
      token,
      elements: [],
      changes: new Map<E, StyleChange[]>(),
    };
    if (!group.elements.includes(sample.element)) group.elements.push(sample.element);
    group.changes.set(sample.element, [
      ...(group.changes.get(sample.element) ?? []),
      { property: sample.property, oldValue: sample.value, newValue: `var(${token.varName})` },
    ]);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    for (const [element, changes] of group.changes) group.changes.set(element, collapse(changes));
  }
  return Array.from(groups.values()).sort((a, b) => b.elements.length - a.elements.length);
}

/**
 * For each parent's children, take groups of at least three with the same tag
 * and class list; where a strict majority share a value, report the rest.
 */
export function lintSiblings<E>(parents: SiblingSample<E>[][]): SiblingFinding<E>[] {
  const findings: SiblingFinding<E>[] = [];
  for (const children of parents) {
    const groups = new Map<string, SiblingSample<E>[]>();
    for (const child of children) {
      const key = `${child.tag}|${child.classes}`;
      groups.set(key, [...(groups.get(key) ?? []), child]);
    }

    for (const group of groups.values()) {
      if (group.length < 3) continue;
      const merged = new Map<string, SiblingFinding<E>>();
      group[0].values.forEach(({ label }, index) => {
        const counts = new Map<string, number>();
        for (const sample of group) {
          const value = sample.values[index].value;
          counts.set(value, (counts.get(value) ?? 0) + 1);
        }
        const [majority, count] = Array.from(counts).sort((a, b) => b[1] - a[1])[0];
        if (count === group.length || count * 2 <= group.length) return;

        for (const sample of group) {
          const raw = sample.values[index].value;
          if (raw === majority) continue;
          const value = displayValue(raw);
          const key = `${label}|${value}|${majority}`;
          const finding = merged.get(key) ?? {
            label,
            value,
            majority: displayValue(majority),
            elements: [],
          };
          if (!finding.elements.includes(sample.element)) finding.elements.push(sample.element);
          merged.set(key, finding);
        }
      });
      findings.push(...merged.values());
    }
  }
  return findings;
}

/**
 * Pending edits with the lint fixes added as normal-state changes. Where an
 * edit and a fix change the same property of an element, the edit stands.
 */
export function mergePending<E>(
  fixes: Map<E, StyleChange[]>,
  edits: Map<E, Map<ElementState, StyleChange[]>>
): Map<E, Map<ElementState, StyleChange[]>> {
  const merged = new Map(edits);
  for (const [element, changes] of fixes) {
    const states = new Map(merged.get(element));
    const edited = states.get('normal') ?? [];
    states.set('normal', [
      ...edited,
      ...changes.filter((fix) => !edited.some((edit) => edit.property === fix.property)),
    ]);
    merged.set(element, states);
  }
  return merged;
}

export function countElements(count: number): string {
  return `${count} ${count === 1 ? 'element' : 'elements'}`;
}

export function tokenNote(finding: TokenFinding<unknown>): string {
  const { label, value, token, elements } = finding;
  return `${label} ${value} is close to token ${token.name} (${token.varName}, ${displayValue(token.value)}). Use the token. ${countElements(elements.length)}.`;
}

export function siblingNote(finding: SiblingFinding<unknown>): string {
  const { label, value, majority, elements } = finding;
  return `${label} ${value} differs from its siblings, which use ${majority}. Make it match. ${countElements(elements.length)}.`;
}

const KIND_NAME: Record<TokenKind, [one: string, many: string]> = {
  color: ['colour', 'colours'],
  text: ['text style', 'text styles'],
  space: ['spacing', 'spacing'],
  radius: ['radius', 'radius'],
};

/** The line that says what the near-miss check is measuring against. */
export function describeTokens(tokens: LintTokens): string {
  const kinds = Object.keys(KIND_NAME) as TokenKind[];
  const found = kinds.filter((kind) => tokens[kind].length > 0);
  const missing = kinds.filter((kind) => tokens[kind].length === 0).map((kind) => KIND_NAME[kind][0]);

  if (found.length === 0) {
    return 'This page declares no design tokens as CSS variables, so only siblings are compared with each other.';
  }
  const counts = found
    .map((kind) => `${tokens[kind].length} ${KIND_NAME[kind][tokens[kind].length === 1 ? 0 : 1]}`)
    .join(', ');
  if (missing.length === 0) return `${counts} tokens found on this page.`;
  const names =
    missing.length === 1
      ? missing[0]
      : `${missing.slice(0, -1).join(', ')} or ${missing[missing.length - 1]}`;
  return `${counts} tokens found on this page. No ${names} tokens, so ${missing.length === 1 ? 'that is' : 'those are'} not checked.`;
}
