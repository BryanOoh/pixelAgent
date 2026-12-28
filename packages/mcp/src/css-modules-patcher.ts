/**
 * CSS Modules patcher.
 *
 * Given a source line referencing `styles.X` and a style change, locates the
 * companion `.module.css` file via the import statement, then rewrites the
 * matching CSS rule in place.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import type { StyleChange, UnwrittenChange } from '@pixelagent/shared';
import { assertWithinProject } from './path-utils.js';
import {
  applyChangeToRuleBody,
  computeChangedLines,
  failAll,
  findCssRule,
  findCssRuleInMedia,
  insertStateRule,
} from './css-rule-utils.js';
import { atRule, cssRuleKey, type PatchContext } from './patch-context.js';

export interface CssModulePatchResult {
  patchedFile: string;
  linesChanged: number[];
  warnings: string[];
  unwritten: UnwrittenChange[];
}

export async function patchCssModulesFile(
  projectRoot: string,
  sourceFilePath: string,
  sourceLine: string,
  changes: StyleChange[],
  ctx: PatchContext = { state: 'normal', targetScope: 'all-instances' }
): Promise<CssModulePatchResult | null> {
  const className = extractStylesReference(sourceLine);
  if (!className) {
    return {
      patchedFile: relative(projectRoot, sourceFilePath),
      linesChanged: [],
      ...failAll(changes, `STYLING_AMBIGUOUS: No styles.X reference found on source line`),
    };
  }

  const sourceContent = await readFile(sourceFilePath, 'utf-8');
  const importPath = findModuleCssImport(sourceContent);
  if (!importPath) {
    return {
      patchedFile: relative(projectRoot, sourceFilePath),
      linesChanged: [],
      ...failAll(
        changes,
        `SOURCE_NOT_FOUND: No .module.css import in ${relative(projectRoot, sourceFilePath)}`
      ),
    };
  }

  const cssAbsPath = resolve(dirname(sourceFilePath), importPath);
  assertWithinProject(projectRoot, relative(projectRoot, cssAbsPath));

  let cssContent: string;
  try {
    cssContent = await readFile(cssAbsPath, 'utf-8');
  } catch {
    return {
      patchedFile: relative(projectRoot, cssAbsPath),
      linesChanged: [],
      ...failAll(changes, `SOURCE_NOT_FOUND: Cannot read ${importPath}`),
    };
  }

  const ruleKey = cssRuleKey(className, ctx);
  const isStateRule = ruleKey !== className;
  const scope = atRule(ctx);
  const rule = scope
    ? findCssRuleInMedia(cssContent, ruleKey, scope)
    : findCssRule(cssContent, ruleKey);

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
      return { patchedFile: relative(projectRoot, cssAbsPath), linesChanged: [], warnings, unwritten };
    }

    await writeFile(cssAbsPath, newContent, 'utf-8');
    return {
      patchedFile: relative(projectRoot, cssAbsPath),
      linesChanged: computeChangedLines(cssContent, newContent),
      warnings,
      unwritten,
    };
  }

  // No matching rule. Create a `.class:state { … }` rule for a pseudo-state
  // rather than writing into the resting rule (which would corrupt normal).
  if (isStateRule || scope) {
    const newContent = insertStateRule(cssContent, className, ruleKey, changes, scope);
    await writeFile(cssAbsPath, newContent, 'utf-8');
    return {
      patchedFile: relative(projectRoot, cssAbsPath),
      linesChanged: computeChangedLines(cssContent, newContent),
      warnings: [],
      unwritten: [],
    };
  }

  return {
    patchedFile: relative(projectRoot, cssAbsPath),
    linesChanged: [],
    ...failAll(changes, `SOURCE_NOT_FOUND: No .${ruleKey} rule in ${importPath}`),
  };
}

function extractStylesReference(line: string): string | null {
  const dotMatch = line.match(/styles\.([A-Za-z_][\w$]*)/);
  if (dotMatch) return dotMatch[1];
  const bracketMatch = line.match(/styles\[['"]([^'"]+)['"]\]/);
  if (bracketMatch) return bracketMatch[1];
  return null;
}

function findModuleCssImport(source: string): string | null {
  const defaultImport = source.match(
    /import\s+\w+\s+from\s+['"]([^'"]+\.module\.css)['"]/
  );
  if (defaultImport) return defaultImport[1];
  const nsImport = source.match(
    /import\s+\*\s+as\s+\w+\s+from\s+['"]([^'"]+\.module\.css)['"]/
  );
  if (nsImport) return nsImport[1];
  return null;
}
