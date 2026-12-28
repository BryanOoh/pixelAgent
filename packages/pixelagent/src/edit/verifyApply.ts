import type { ElementState, StyleChange } from '@pixelagent/shared';
import { parseCssColor } from './colorModel.js';
import { isMotionProperty, linearStops, parseTime, splitList } from './motion.js';

export interface VerifyEdit {
  elementSelector: string;
  state: ElementState;
  changes: StyleChange[];
  /** Elements picked before the patch. Used while still in the page; otherwise the selector is queried. */
  elements?: Element[];
}

export type VerifyOutcome =
  | { status: 'matched' }
  | { status: 'mismatched'; actual: string }
  | { status: 'not-checked'; reason: string };

export type ChangeCheck = VerifyOutcome & {
  /** Index of the edit this change belongs to. */
  edit: number;
  elementSelector: string;
  property: string;
  asked: string;
  /** How many elements were read, and how many of them did not match. */
  elements: number;
  failing: number;
};

type Token =
  | { kind: 'px' | 'number'; n: number }
  | { kind: 'color'; rgba: [number, number, number, number] }
  | { kind: 'keyword'; word: string };

const LENGTH_TOLERANCE_PX = 0.5;
const VERIFY_INTERVAL_MS = 100;
const VERIFY_TIMEOUT_MS = 3000;
const ANIMATING = 'element is animating';
const STALE_PREVIEW = 'the panel preview is still on the element';

const TEXT_PROPERTIES = new Set(['textContent', 'text', 'value']);
const BOX_PROPERTIES = new Set([
  'padding',
  'margin',
  'border-width',
  'border-style',
  'border-color',
  'border-radius',
]);
const DECORATION_LINES = new Set(['none', 'underline', 'overline', 'line-through']);
const WEIGHT_NAMES: Record<string, string> = { normal: '400', bold: '700' };

function splitTokens(value: string): string[] {
  return value.trim().match(/[^\s(]+\([^)]*\)|\S+/g) ?? [];
}

function parseColor(token: string): [number, number, number, number] | null {
  if (token === 'transparent') return [0, 0, 0, 0];
  const rgb = parseCssColor(token);
  if (!rgb) return null;
  const parts = token.startsWith('rgb') ? token.slice(token.indexOf('(') + 1, -1).split(',') : [];
  const alpha = parts.length === 4 ? Number(parts[3]) : 1;
  return Number.isFinite(alpha) ? [rgb.r, rgb.g, rgb.b, alpha] : null;
}

function classify(raw: string, isColor: boolean): Token | null {
  const token = raw.toLowerCase();
  if (isColor) {
    const rgba = parseColor(token);
    return rgba ? { kind: 'color', rgba } : null;
  }
  const px = token.match(/^(-?\d*\.?\d+)px$/);
  if (px) return { kind: 'px', n: parseFloat(px[1]) };
  if (/^-?\d*\.?\d+$/.test(token)) return { kind: 'number', n: parseFloat(token) };
  if (/^[a-z-]+$/.test(token)) return { kind: 'keyword', word: token };
  return null;
}

function tokensEqual(asked: Token, actual: Token): boolean | null {
  if (asked.kind === 'color' && actual.kind === 'color') {
    return (
      asked.rgba.slice(0, 3).every((channel, i) => channel === actual.rgba[i]) &&
      Math.abs(asked.rgba[3] - actual.rgba[3]) <= 0.01
    );
  }
  if (asked.kind === 'keyword' && actual.kind === 'keyword') return asked.word === actual.word;
  if (asked.kind === 'keyword') return null;
  if (actual.kind === 'keyword' || asked.kind === 'color' || actual.kind === 'color') return false;
  if (asked.kind === actual.kind || asked.n === 0 || actual.n === 0) {
    const tolerance = asked.kind === 'px' || actual.kind === 'px' ? LENGTH_TOLERANCE_PX : 0.005;
    return Math.abs(asked.n - actual.n) <= tolerance;
  }
  return false;
}

function expand(property: string, tokens: string[]): string[] {
  if (BOX_PROPERTIES.has(property) && tokens.length >= 1 && tokens.length <= 3) {
    const [top, right = top, bottom = top] = tokens;
    return [top, right, bottom, right];
  }
  if (property === 'gap' && tokens.length === 1) return [tokens[0], tokens[0]];
  return tokens;
}

function firstFamily(value: string): string {
  return value.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase();
}

/**
 * Compares an asked CSS value with what the page computed. `fontSize` is the
 * element's computed font-size, needed to read a unitless line-height.
 */
export function compareStyleValue(
  property: string,
  asked: string,
  actual: string,
  fontSize = ''
): VerifyOutcome {
  if (!actual.trim()) return { status: 'not-checked', reason: 'computed value is empty' };
  const mismatched: VerifyOutcome = { status: 'mismatched', actual };
  const unreadable = (value: string): VerifyOutcome => ({
    status: 'not-checked',
    reason: `cannot compare ${value} for ${property}`,
  });

  if (isMotionProperty(property)) {
    // Times compare in ms and linear() by its stops: the browser reads 300ms back as 0.3s and adds a position to every stop.
    const read = (list: string) =>
      splitList(list)
        .map((item) => parseTime(item) ?? linearStops(item)?.join() ?? item.replace(/\s+/g, ''))
        .join();
    return read(asked) === read(actual) ? { status: 'matched' } : mismatched;
  }

  if (property === 'font-family') {
    return firstFamily(asked) === firstFamily(actual) ? { status: 'matched' } : mismatched;
  }

  let askedTokens = splitTokens(asked);
  let actualTokens = splitTokens(actual);
  if (property === 'text-decoration') {
    askedTokens = askedTokens.filter((t) => DECORATION_LINES.has(t)).sort();
    actualTokens = actualTokens.filter((t) => DECORATION_LINES.has(t)).sort();
    if (askedTokens.length === 0) return unreadable(asked);
  }
  if (property === 'font-weight') {
    askedTokens = askedTokens.map((t) => WEIGHT_NAMES[t.toLowerCase()] ?? t);
    actualTokens = actualTokens.map((t) => WEIGHT_NAMES[t.toLowerCase()] ?? t);
  }
  if (property === 'line-height' && /^\d*\.?\d+$/.test(asked.trim()) && /px$/.test(actual)) {
    askedTokens = [`${parseFloat(asked) * parseFloat(fontSize)}px`];
  }
  askedTokens = expand(property, askedTokens);
  actualTokens = expand(property, actualTokens);

  const isColor = property.endsWith('color');
  const askedParsed = askedTokens.map((t) => classify(t, isColor));
  const actualParsed = actualTokens.map((t) => classify(t, isColor));
  if (askedParsed.includes(null)) return unreadable(asked);
  if (actualParsed.includes(null)) return unreadable(actual);
  if (askedParsed.length !== actualParsed.length) return mismatched;

  let undecided = false;
  for (let i = 0; i < askedParsed.length; i++) {
    const equal = tokensEqual(askedParsed[i]!, actualParsed[i]!);
    if (equal === false) return mismatched;
    if (equal === null) undecided = true;
  }
  return undecided ? unreadable(`${asked} with ${actual}`) : { status: 'matched' };
}

function resolveElements(edit: VerifyEdit): Element[] {
  const live = edit.elements?.filter((el) => el.isConnected) ?? [];
  if (live.length > 0) return live;
  try {
    return Array.from(document.querySelectorAll(edit.elementSelector));
  } catch {
    return [];
  }
}

function readText(element: Element, property: string): string | null {
  if (property !== 'value') return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
    ? element.value
    : null;
}

function checkText(element: Element, change: StyleChange): VerifyOutcome {
  const actual = readText(element, change.property);
  if (actual === null) return { status: 'not-checked', reason: 'element has no value' };
  const asked =
    change.property === 'value' ? change.newValue : change.newValue.replace(/\s+/g, ' ').trim();
  return actual === asked ? { status: 'matched' } : { status: 'mismatched', actual };
}

function checkStyle(element: Element, change: StyleChange): VerifyOutcome {
  // Note: any running animation on the element blocks the read, even one
  // on another property; narrow to the animated property if spinners get edited.
  // getAnimations() also flushes style, so a transition the revert just
  // started is already listed here.
  if (element.getAnimations?.().some((a) => a.playState === 'running')) {
    return { status: 'not-checked', reason: ANIMATING };
  }
  const computed = getComputedStyle(element);
  const actualProperty =
    change.property === 'text-decoration' ? 'text-decoration-line' : change.property;
  return compareStyleValue(
    change.property,
    change.newValue.replace(/var\((--[\w-]+)\)/g, (_, name: string) =>
      computed.getPropertyValue(name).trim()
    ),
    computed.getPropertyValue(actualProperty),
    computed.getPropertyValue('font-size')
  );
}

/**
 * Compares each asked change with what the page shows now. Reads only; an
 * edit that matches several elements passes only when all of them do.
 */
export function verifyEdits(edits: VerifyEdit[]): ChangeCheck[] {
  return edits.flatMap((edit, index) => {
    const elements = edit.state === 'normal' ? resolveElements(edit) : [];
    return edit.changes.map((change): ChangeCheck => {
      const base = {
        edit: index,
        elementSelector: edit.elementSelector,
        property: change.property,
        asked: change.newValue,
        elements: elements.length,
        failing: 0,
      };
      if (edit.state !== 'normal') {
        return { ...base, status: 'not-checked', reason: 'state cannot be read from the page' };
      }
      if (elements.length === 0) {
        return { ...base, status: 'not-checked', reason: 'element not found' };
      }
      const outcomes = elements.map((el) =>
        TEXT_PROPERTIES.has(change.property) ? checkText(el, change) : checkStyle(el, change)
      );
      const failed = outcomes.filter((o) => o.status === 'mismatched');
      const outcome =
        failed[0] ?? outcomes.find((o) => o.status === 'not-checked') ?? outcomes[0];
      return { ...base, ...outcome, failing: failed.length };
    });
  });
}

function findStalePreviews(edits: VerifyEdit[]): Set<string> {
  const stale = new Set<string>();
  edits.forEach((edit, index) => {
    if (edit.state !== 'normal') return;
    for (const element of resolveElements(edit)) {
      for (const change of edit.changes) {
        const isStale = TEXT_PROPERTIES.has(change.property)
          ? checkText(element, change).status === 'matched'
          : element instanceof HTMLElement &&
            compareStyleValue(
              change.property,
              change.newValue,
              element.style.getPropertyValue(change.property),
              getComputedStyle(element).getPropertyValue('font-size')
            ).status === 'matched';
        if (isStale) stale.add(`${index}:${change.property}`);
      }
    }
  });
  return stale;
}

/**
 * Verification for a dev-server Apply. Call it synchronously after the panel
 * has reverted its inline preview. Anything that still carries the asked value
 * at that moment is a preview the revert missed, not the patched source, and
 * is reported as not checked. The patched module re-renders some time later
 * and nothing announces it, so the page is re-read every 100ms until nothing
 * mismatches or 3s have passed.
 */
export async function verifyAfterApply(edits: VerifyEdit[]): Promise<ChangeCheck[]> {
  const stale = findStalePreviews(edits);
  const deadline = Date.now() + VERIFY_TIMEOUT_MS;
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, VERIFY_INTERVAL_MS));
    const checks = verifyEdits(edits).map(
      (check): ChangeCheck =>
        stale.has(`${check.edit}:${check.property}`)
          ? { ...check, status: 'not-checked', reason: STALE_PREVIEW, failing: 0 }
          : check
    );
    const unsettled = checks.some(
      (c) => c.status === 'mismatched' || (c.status === 'not-checked' && c.reason === ANIMATING)
    );
    if (!unsettled || Date.now() >= deadline) return checks;
  }
}

/** Status-line counts plus one line per change that did not verify. */
export function summarizeChecks(checks: ChangeCheck[]): {
  total: number;
  mismatched: number;
  notChecked: number;
  detail: string;
} {
  const lines: string[] = [];
  let mismatched = 0;
  let notChecked = 0;
  for (const check of checks) {
    if (check.status === 'matched') continue;
    const where = `${check.elementSelector} ${check.property}: asked ${check.asked}`;
    if (check.status === 'mismatched') {
      mismatched += 1;
      const share = check.elements > 1 ? ` (${check.failing} of ${check.elements} elements)` : '';
      lines.push(`${where}, got ${check.actual}${share}`);
    } else {
      notChecked += 1;
      lines.push(`${where}, not checked: ${check.reason}`);
    }
  }
  return { total: checks.length, mismatched, notChecked, detail: lines.join('\n') };
}
