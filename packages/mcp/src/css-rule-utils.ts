import type { StyleChange, UnwrittenChange } from '@pixelagent/shared';

export function failAll(
  changes: StyleChange[],
  reason: string
): { warnings: string[]; unwritten: UnwrittenChange[] } {
  return {
    warnings: [reason],
    unwritten: changes.map((change) => ({ property: change.property, reason })),
  };
}

export interface RuleMatch {
  className: string;
  start: number;
  end: number;
  body: string;
}

export function findCssRule(css: string, className: string): RuleMatch | null {
  return (
    matchRules(css, new RegExp(`\\.${escapeRegex(className)}(?![\\w-])\\s*\\{`, 'g'), className)[0] ??
    null
  );
}

/**
 * Every rule whose selector is `selector` as the browser reports it; the
 * source may differ in whitespace and in quotes around attribute values.
 */
export function findCssRulesBySelector(css: string, selector: string): RuleMatch[] {
  const pattern = selector
    .trim()
    .split(/\s+/)
    .map((part) => escapeRegex(part).replace(/"/g, `["']?`))
    .join('\\s+')
    .replace(/\\s\+([>+~]|\\\+)\\s\+/g, '\\s*$1\\s*');
  return matchRules(css, new RegExp(`(?<![\\w-])${pattern}\\s*\\{`, 'g'), selector);
}

function matchRules(css: string, selectorRegex: RegExp, className: string): RuleMatch[] {
  const rules: RuleMatch[] = [];
  for (const m of css.matchAll(selectorRegex)) {
    let depth = 0;
    for (let i = m.index + m[0].length - 1; i < css.length; i++) {
      const ch = css[i];
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          rules.push({ className, start: m.index, end: i + 1, body: css.slice(m.index, i + 1) });
          break;
        }
      }
    }
  }
  return rules;
}

/** The innermost `@media` or `@container` a position is inside, without whitespace. */
export function conditionAt(css: string, index: number): string | undefined {
  return matchRules(css, /@(?:media|container)[^{]*\{/g, '')
    .filter((block) => block.start < index && index < block.end)
    .at(-1)
    ?.body.split('{')[0]
    .replace(/\s+/g, '');
}

export function applyChangeToRuleBody(
  body: string,
  change: StyleChange
): { body: string; changed: boolean; warning?: string } {
  const { property, newValue } = change;
  const escapedProp = escapeRegex(property);
  const declRegex = new RegExp(
    `(^|[;{\\s])(${escapedProp})\\s*:\\s*([^;}]+)(;?)`,
    'm'
  );
  const declMatch = body.match(declRegex);

  if (declMatch) {
    const replaced = body.replace(declRegex, (_full, lead, prop, _oldVal, semi) => {
      const trailing = semi || ';';
      return `${lead}${prop}: ${newValue}${trailing}`;
    });
    return { body: replaced, changed: replaced !== body };
  }

  const closeBraceIdx = body.lastIndexOf('}');
  if (closeBraceIdx === -1) {
    return {
      body,
      changed: false,
      warning: `PATCH_CONFLICT: malformed CSS rule for property "${property}"`,
    };
  }

  const indentMatch = body.match(/\n([ \t]+)[\w-]+\s*:/);
  const indent = indentMatch ? indentMatch[1] : '  ';
  const before = body.slice(0, closeBraceIdx).replace(/\s*$/, '');
  const closing = body.slice(0, closeBraceIdx).match(/\n([ \t]*)$/)?.[1] ?? '';
  const newBody = `${before}\n${indent}${property}: ${newValue};\n${closing}}`;
  return { body: newBody, changed: true };
}

/**
 * Build a `.class:state { … }` block and splice it into the stylesheet —
 * right after the base class rule when present (for locality) or at end of
 * file otherwise. Used when a pseudo-state edit has no existing rule to patch;
 * creating a dedicated rule keeps the change out of the resting/normal style.
 * With `atRule` (`@media …` or `@container …`), the block is wrapped in its own such rule.
 */
export function insertStateRule(
  css: string,
  className: string,
  ruleKey: string,
  changes: StyleChange[],
  atRule?: string
): string {
  const pad = atRule ? '  ' : '';
  const decls = changes.map((c) => `${pad}  ${c.property}: ${c.newValue};`).join('\n');
  const rule = `${pad}.${ruleKey} {\n${decls}\n${pad}}`;
  const block = atRule ? `${atRule} {\n${rule}\n}` : rule;

  const baseRule = findCssRule(css, className);
  if (baseRule) {
    return `${css.slice(0, baseRule.end)}\n\n${block}${css.slice(baseRule.end)}`;
  }
  const sep = css.length === 0 || css.endsWith('\n') ? '\n' : '\n\n';
  return `${css}${sep}${block}\n`;
}

export function computeChangedLines(before: string, after: string): number[] {
  const beforeLines = before.split('\n');
  const afterLines = after.split('\n');
  const changed: number[] = [];
  const max = Math.max(beforeLines.length, afterLines.length);
  for (let i = 0; i < max; i++) {
    if (beforeLines[i] !== afterLines[i]) {
      changed.push(i + 1);
    }
  }
  return changed;
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractPrimaryClass(selector: string): string | null {
  const matches = selector.match(/\.([a-zA-Z_][\w-]*)/g);
  if (!matches?.length) return null;
  return matches[matches.length - 1].slice(1);
}

/** Locate a rule inside the `@media` or `@container` block that opens like `atRule`, whitespace aside (absolute indices in full file). */
export function findCssRuleInMedia(
  css: string,
  ruleKey: string,
  atRule: string
): RuleMatch | null {
  const wanted = atRule.replace(/\s+/g, '');
  for (const at of css.matchAll(/(@(?:media|container)[^{]*)\{/g)) {
    if (at[1].replace(/\s+/g, '') !== wanted) continue;
    const blockStart = at.index + at[0].length;
    let depth = 1;
    let i = blockStart;
    for (; i < css.length && depth > 0; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') depth--;
    }
    const inner = findCssRule(css.slice(blockStart, i - 1), ruleKey);
    if (inner) {
      return { ...inner, start: blockStart + inner.start, end: blockStart + inner.end };
    }
  }
  return null;
}
