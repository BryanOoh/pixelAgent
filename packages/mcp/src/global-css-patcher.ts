import { readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve } from 'node:path';
import type { StyleChange, UnwrittenChange } from '@pixelagent/shared';
import { assertWithinProject } from './path-utils.js';
import {
  applyChangeToRuleBody,
  computeChangedLines,
  failAll,
  escapeRegex,
  extractPrimaryClass,
  findCssRule,
  findCssRuleInMedia,
  findCssRulesBySelector,
  insertStateRule,
} from './css-rule-utils.js';
import { atRule, cssRuleKey, type PatchContext } from './patch-context.js';

export interface GlobalCssPatchResult {
  patchedFile: string;
  linesChanged: number[];
  warnings: string[];
  unwritten: UnwrittenChange[];
}

const PREFERRED_CSS_PATHS = [
  'packages/demo/src/app.css',
  'src/app.css',
  'src/index.css',
  'src/styles.css',
  'app/globals.css',
];

const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage']);

export async function patchGlobalCssFile(
  projectRoot: string,
  elementSelector: string,
  changes: StyleChange[],
  ctx: PatchContext = { state: 'normal', targetScope: 'all-instances' },
  sourceFile: string | null = null
): Promise<GlobalCssPatchResult | null> {
  const primaryClass = extractPrimaryClass(elementSelector);
  if (!primaryClass) {
    return {
      patchedFile: '',
      linesChanged: [],
      ...failAll(changes, `STYLING_AMBIGUOUS: No class in selector "${elementSelector}"`),
    };
  }

  const ownClasses =
    elementSelector.trim().split(/[\s>+~]+/).pop()?.match(/\.[a-zA-Z_][\w-]*/g) ?? [];
  const candidates = ownClasses.length
    ? ownClasses.map((c) => c.slice(1)).reverse()
    : [primaryClass];

  let className = primaryClass;
  let cssRelPath: string | null = null;
  for (const candidate of candidates) {
    cssRelPath = await findStylesheet(
      projectRoot,
      sourceFile,
      (css) => findCssRule(css, candidate) !== null
    );
    if (cssRelPath) {
      className = candidate;
      break;
    }
  }
  if (!cssRelPath) {
    const tried = candidates.map((c) => `.${c}`).join(' or ');
    return {
      patchedFile: '',
      linesChanged: [],
      ...failAll(changes, `SOURCE_NOT_FOUND: No stylesheet rule for ${tried}`),
    };
  }

  const cssAbsPath = assertWithinProject(projectRoot, cssRelPath);
  const cssContent = await readFile(cssAbsPath, 'utf-8');
  const ruleKey = cssRuleKey(className, ctx);
  const isStateRule = ruleKey !== className;
  const scope = atRule(ctx);
  const rule = scope
    ? findCssRuleInMedia(cssContent, ruleKey, scope)
    : findCssRule(cssContent, ruleKey);

  // Existing rule (the base class rule, or an already-present `:state` rule):
  // patch the matching declarations in place.
  if (rule) {
    const warnings: string[] = [];
    const unwritten: UnwrittenChange[] = [];
    let newBody = rule.body;

    for (const change of changes) {
      const updated = applyChangeToRuleBody(newBody, change);
      if (updated.changed) {
        newBody = updated.body;
      } else if (updated.warning) {
        warnings.push(updated.warning);
        unwritten.push({ property: change.property, reason: updated.warning });
      }
    }

    const newContent =
      cssContent.slice(0, rule.start) + newBody + cssContent.slice(rule.end);

    if (newContent === cssContent) {
      return { patchedFile: cssRelPath, linesChanged: [], warnings, unwritten };
    }

    await writeFile(cssAbsPath, newContent, 'utf-8');
    return {
      patchedFile: cssRelPath,
      linesChanged: computeChangedLines(cssContent, newContent),
      warnings,
      unwritten,
    };
  }

  // No matching rule. For a pseudo-state, CREATE a new `.class:state { … }`
  // rule instead of falling back to the base class — writing a hover/focus/etc.
  // change into the resting rule would corrupt the normal state.
  if (isStateRule || scope) {
    const newContent = insertStateRule(cssContent, className, ruleKey, changes, scope);
    await writeFile(cssAbsPath, newContent, 'utf-8');
    return {
      patchedFile: cssRelPath,
      linesChanged: computeChangedLines(cssContent, newContent),
      warnings: [],
      unwritten: [],
    };
  }

  return {
    patchedFile: cssRelPath,
    linesChanged: [],
    ...failAll(changes, `SOURCE_NOT_FOUND: No .${ruleKey} rule in ${cssRelPath}`),
  };
}

/**
 * Patch each change into the rule its `ruleSelector` names. A style change
 * whose rule does not exist yet gets a new rule after the base class rule; a
 * variable is only ever rewritten where it is already defined.
 */
export async function patchCssRulesBySelector(
  projectRoot: string,
  changes: StyleChange[],
  sourceFile: string | null = null
): Promise<GlobalCssPatchResult> {
  const result: GlobalCssPatchResult = {
    patchedFile: '',
    linesChanged: [],
    warnings: [],
    unwritten: [],
  };

  for (const change of changes) {
    const selector = change.ruleSelector ?? '';
    const baseClass = change.property.startsWith('--') ? null : extractPrimaryClass(selector);
    const declares = new RegExp(`[;{\\s]${escapeRegex(change.property)}\\s*:`);
    const cssRelPath =
      (await findStylesheet(projectRoot, sourceFile, (css) =>
        findCssRulesBySelector(css, selector).some((r) => declares.test(r.body))
      )) ??
      (await findStylesheet(
        projectRoot,
        sourceFile,
        (css) => findCssRulesBySelector(css, selector).length > 0
      )) ??
      (baseClass
        ? await findStylesheet(projectRoot, sourceFile, (css) => findCssRule(css, baseClass) !== null)
        : null);
    if (!cssRelPath) {
      const reason = `SOURCE_NOT_FOUND: No stylesheet rule for ${selector}`;
      result.warnings.push(reason);
      result.unwritten.push({ property: change.property, reason });
      continue;
    }

    const cssAbsPath = assertWithinProject(projectRoot, cssRelPath);
    const css = await readFile(cssAbsPath, 'utf-8');
    const rules = findCssRulesBySelector(css, selector);
    const rule = rules.find((r) => declares.test(r.body)) ?? rules[0];

    let next = css;
    if (rule) {
      const updated = applyChangeToRuleBody(rule.body, change);
      if (updated.warning) {
        result.warnings.push(updated.warning);
        result.unwritten.push({ property: change.property, reason: updated.warning });
      }
      next = css.slice(0, rule.start) + updated.body + css.slice(rule.end);
    } else {
      const end = findCssRule(css, baseClass ?? '')?.end ?? css.length;
      next = `${css.slice(0, end)}\n\n${selector} {\n  ${change.property}: ${change.newValue};\n}${css.slice(end)}`;
    }
    if (next === css) continue;

    await writeFile(cssAbsPath, next, 'utf-8');
    result.patchedFile = cssRelPath;
    result.linesChanged.push(...computeChangedLines(css, next));
  }

  return result;
}

async function findStylesheet(
  projectRoot: string,
  sourceFile: string | null,
  has: (css: string) => boolean
): Promise<string | null> {
  const imported = sourceFile ? await importedStylesheets(projectRoot, sourceFile) : [];
  for (const rel of [...imported, ...PREFERRED_CSS_PATHS]) {
    if (await fileHas(projectRoot, rel, has)) return rel;
  }

  return walkForRule(projectRoot, has, projectRoot);
}

async function importedStylesheets(projectRoot: string, sourceFile: string): Promise<string[]> {
  const sourcePath = resolve(projectRoot, sourceFile);
  let source: string;
  try {
    source = await readFile(sourcePath, 'utf-8');
  } catch {
    return [];
  }
  return [...source.matchAll(/^\s*import\s+['"](\.[^'"]+\.css)['"]/gm)]
    .map((m) => relative(projectRoot, resolve(dirname(sourcePath), m[1])))
    .filter((rel) => !rel.startsWith('..'));
}

async function fileHas(
  projectRoot: string,
  relPath: string,
  has: (css: string) => boolean
): Promise<boolean> {
  try {
    return has(await readFile(resolve(projectRoot, relPath), 'utf-8'));
  } catch {
    return false;
  }
}

async function walkForRule(
  dir: string,
  has: (css: string) => boolean,
  projectRoot: string
): Promise<string | null> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.') || SKIPPED_DIRS.has(entry.name)) continue;

    const full = join(dir, entry.name);

    if (entry.isDirectory()) {
      const found = await walkForRule(full, has, projectRoot);
      if (found) return found;
    } else if (entry.isFile() && extname(entry.name) === '.css' && !entry.name.endsWith('.module.css')) {
      const rel = relative(projectRoot, full);
      if (await fileHas(projectRoot, rel, has)) return rel;
    }
  }

  return null;
}
