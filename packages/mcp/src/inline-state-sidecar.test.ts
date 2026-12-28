import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ApplyPayload } from '@pixelagent/shared';
import {
  addClassNameToJsxLine,
  applyVisualDiff,
  ensureSidecarImport,
  findExistingPaClass,
  generatePaClassName,
} from './tools.js';

describe('inline + state helpers', () => {
  describe('generatePaClassName', () => {
    it('picks the first unused slot in the file', () => {
      expect(generatePaClassName('src/App.tsx', ['<p>'])).toBe('pa-App-1');
    });
    it('skips classes already in use to avoid collisions on shifted lines', () => {
      const lines = [
        `<h1 className="pa-App-1">`,
        `<p className="pa-App-2">`,
      ];
      expect(generatePaClassName('src/App.tsx', lines)).toBe('pa-App-3');
    });
    it('sanitizes basenames', () => {
      expect(generatePaClassName('src/My File.tsx', [])).toBe('pa-MyFile-1');
    });
  });

  describe('findExistingPaClass', () => {
    it('returns the pa-* class when present', () => {
      expect(findExistingPaClass(`  <p className="foo pa-App-8 bar">`)).toBe('pa-App-8');
    });
    it('returns null when absent', () => {
      expect(findExistingPaClass(`  <p className="foo bar">`)).toBeNull();
      expect(findExistingPaClass(`  <p style={{}}>`)).toBeNull();
    });
  });

  describe('addClassNameToJsxLine', () => {
    it('appends to an existing string className', () => {
      const out = addClassNameToJsxLine(`  <p className="foo">Hello</p>`, 'pa-App-8');
      expect(out.warning).toBeUndefined();
      expect(out.line).toContain(`className="foo pa-App-8"`);
    });
    it('does not duplicate an already-present class', () => {
      const out = addClassNameToJsxLine(
        `  <p className="foo pa-App-8">Hello</p>`,
        'pa-App-8'
      );
      expect(out.line).toContain(`className="foo pa-App-8"`);
      // No duplication
      expect(out.line.match(/pa-App-8/g)?.length).toBe(1);
    });
    it('injects className when none exists', () => {
      const out = addClassNameToJsxLine(`  <p>Hello</p>`, 'pa-App-8');
      expect(out.line).toBe(`  <p className="pa-App-8">Hello</p>`);
    });
    it('warns for dynamic className={expr}', () => {
      const out = addClassNameToJsxLine(`  <p className={x}>Hello</p>`, 'pa-App-8');
      expect(out.warning).toBeDefined();
    });
  });

  describe('ensureSidecarImport', () => {
    it('inserts after the last import block', () => {
      const lines = [
        `import React from 'react';`,
        `import './app.css';`,
        ``,
        `export function App() {`,
        `  return <p>Hello</p>;`,
        `}`,
      ];
      const inserted = ensureSidecarImport(lines, './pixelagent-styles.css');
      expect(inserted).toBe(true);
      expect(lines[2]).toBe(`import './pixelagent-styles.css';`);
      expect(lines[3]).toBe(``);
    });
    it('is idempotent when import is already present', () => {
      const lines = [
        `import './pixelagent-styles.css';`,
        ``,
        `export function App() {}`,
      ];
      const before = [...lines];
      const inserted = ensureSidecarImport(lines, './pixelagent-styles.css');
      expect(inserted).toBe(false);
      expect(lines).toEqual(before);
    });
  });
});

describe('applyVisualDiff (inline + state)', () => {
  let dir: string;

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('creates sidecar CSS, adds import, adds className, writes :hover rule', async () => {
    dir = await mkdtemp(join(tmpdir(), 'pixelagent-state-'));
    const srcDir = join(dir, 'src');
    await writeFile(join(dir, 'package.json'), '{}', 'utf-8');
    const srcFile = 'src/App.tsx';
    const srcAbs = join(dir, srcFile);
    await import('node:fs/promises').then((fs) => fs.mkdir(srcDir, { recursive: true }));
    const before = [
      `import { useState } from 'react';`,
      ``,
      `export default function App() {`,
      `  return (`,
      `    <p style={{ color: 'blue' }}>Hello</p>`,
      `  );`,
      `}`,
    ].join('\n');
    await writeFile(srcAbs, before, 'utf-8');

    const payload: ApplyPayload = {
      schemaVersion: 1,
      elementSelector: 'p',
      sourceFile: srcFile,
      lineNumber: 5,
      targetScope: 'this-instance',
      state: 'hover',
      stylingSystem: 'inline',
      changes: [{ property: 'color', oldValue: 'rgb(0,0,255)', newValue: 'red' }],
    };

    const result = await applyVisualDiff(dir, payload);

    expect(result.success).toBe(true);

    const after = await readFile(srcAbs, 'utf-8');
    expect(after).toMatch(/import '\.\/pixelagent-styles\.css';/);
    expect(after).toMatch(/<p className="pa-App-\d+" style=/);

    const css = await readFile(resolve(srcDir, 'pixelagent-styles.css'), 'utf-8');
    expect(css).toMatch(/\.pa-App-\d+:hover\s*\{[^}]*color:\s*red\s*!important[^}]*\}/);
  });

  it('reuses an existing pa-* className on re-apply and merges properties into the same rule', async () => {
    dir = await mkdtemp(join(tmpdir(), 'pixelagent-state-'));
    const srcDir = join(dir, 'src');
    await writeFile(join(dir, 'package.json'), '{}', 'utf-8');
    const srcFile = 'src/App.tsx';
    const srcAbs = join(dir, srcFile);
    await import('node:fs/promises').then((fs) => fs.mkdir(srcDir, { recursive: true }));
    const before = [
      `import './pixelagent-styles.css';`,
      ``,
      `export default function App() {`,
      `  return (`,
      `    <p className="pa-App-5" style={{ color: 'blue' }}>Hello</p>`,
      `  );`,
      `}`,
    ].join('\n');
    await writeFile(srcAbs, before, 'utf-8');
    await writeFile(
      resolve(srcDir, 'pixelagent-styles.css'),
      `.pa-App-5:hover {\n  color: red !important;\n}\n`,
      'utf-8'
    );

    const payload: ApplyPayload = {
      schemaVersion: 1,
      elementSelector: 'p',
      sourceFile: srcFile,
      lineNumber: 5,
      targetScope: 'this-instance',
      state: 'hover',
      stylingSystem: 'inline',
      changes: [
        { property: 'background-color', oldValue: 'transparent', newValue: 'yellow' },
      ],
    };

    const result = await applyVisualDiff(dir, payload);
    expect(result.success).toBe(true);

    // Source line should NOT have a duplicate className.
    const after = await readFile(srcAbs, 'utf-8');
    expect(after.match(/pa-App-5/g)?.length).toBe(1);

    // CSS should now contain both color and background-color in the same :hover rule.
    const css = await readFile(resolve(srcDir, 'pixelagent-styles.css'), 'utf-8');
    expect(css).toMatch(/\.pa-App-5:hover\s*\{[\s\S]*color:\s*red\s*!important/);
    expect(css).toMatch(/\.pa-App-5:hover\s*\{[\s\S]*background-color:\s*yellow\s*!important/);
  });
});

describe('applyVisualDiff (unwritten changes)', () => {
  let dir: string;

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  const base: Omit<ApplyPayload, 'changes' | 'stylingSystem'> = {
    schemaVersion: 1,
    elementSelector: 'div.card',
    sourceFile: 'App.tsx',
    lineNumber: 1,
    targetScope: 'all-instances',
    state: 'normal',
  };

  it('writes what it can and names each change it left out', async () => {
    dir = await mkdtemp(join(tmpdir(), 'pixelagent-unwritten-'));
    await writeFile(join(dir, 'App.tsx'), '<div className="card p-4">Hi</div>', 'utf-8');

    const result = await applyVisualDiff(dir, {
      ...base,
      stylingSystem: 'tailwind',
      changes: [
        { property: 'padding', oldValue: '16px', newValue: '24px' },
        { property: 'clip-path', oldValue: 'none', newValue: 'circle(50%)' },
      ],
    });

    expect(result.success).toBe(true);
    expect(await readFile(join(dir, 'App.tsx'), 'utf-8')).toBe('<div className="card p-6">Hi</div>');
    expect(result.unwritten).toEqual([
      { property: 'clip-path', reason: 'STYLING_AMBIGUOUS: No Tailwind mapping for "clip-path"' },
    ]);
  });

  it('leaves the file alone when the text is not in it, even if other lines hold text', async () => {
    dir = await mkdtemp(join(tmpdir(), 'pixelagent-unwritten-'));
    const before = ['<h1>Title</h1>', '<p className="lead">{copy}</p>'].join('\n');
    await writeFile(join(dir, 'App.tsx'), before, 'utf-8');

    const result = await applyVisualDiff(dir, {
      ...base,
      lineNumber: 2,
      stylingSystem: 'inline',
      changes: [{ property: 'textContent', oldValue: 'Hello there', newValue: 'Hi' }],
    });

    expect(await readFile(join(dir, 'App.tsx'), 'utf-8')).toBe(before);
    expect(result.success).toBe(false);
    expect(result.unwritten).toEqual([
      { property: 'textContent', reason: 'Could not locate text "Hello there"' },
    ]);
  });

  it('changes the text at the element, not an earlier match in the file', async () => {
    dir = await mkdtemp(join(tmpdir(), 'pixelagent-unwritten-'));
    await writeFile(
      join(dir, 'App.tsx'),
      ["import { Brand } from 'brand';", '<span className="logo">', '  Brand', '</span>'].join('\n'),
      'utf-8'
    );

    await applyVisualDiff(dir, {
      ...base,
      lineNumber: 2,
      stylingSystem: 'inline',
      changes: [{ property: 'textContent', oldValue: 'Brand', newValue: 'Brand!' }],
    });

    expect(await readFile(join(dir, 'App.tsx'), 'utf-8')).toBe(
      ["import { Brand } from 'brand';", '<span className="logo">', '  Brand!', '</span>'].join('\n')
    );
  });

  it('reports a Tailwind grid span set by a container query instead of writing it', async () => {
    dir = await mkdtemp(join(tmpdir(), 'pixelagent-unwritten-'));
    const before = '<div className="card col-span-2">Hi</div>';
    await writeFile(join(dir, 'App.tsx'), before, 'utf-8');

    const result = await applyVisualDiff(dir, {
      ...base,
      container: '(min-width: 560px)',
      stylingSystem: 'tailwind',
      changes: [{ property: 'grid-column', oldValue: 'span 2', newValue: 'span 3' }],
    });

    expect(await readFile(join(dir, 'App.tsx'), 'utf-8')).toBe(before);
    expect(result.unwritten).toEqual([
      {
        property: 'grid-column',
        reason: 'STYLING_AMBIGUOUS: No Tailwind variant for @container (min-width: 560px)',
      },
    ]);
  });

  it('names every change when the stylesheet has no rule for the class', async () => {
    dir = await mkdtemp(join(tmpdir(), 'pixelagent-unwritten-'));
    await writeFile(join(dir, 'App.tsx'), '<div className="card">Hi</div>', 'utf-8');

    const result = await applyVisualDiff(dir, {
      ...base,
      stylingSystem: 'global-css',
      changes: [{ property: 'color', oldValue: 'black', newValue: 'red' }],
    });

    expect(result.success).toBe(false);
    expect(result.unwritten).toEqual([
      { property: 'color', reason: 'SOURCE_NOT_FOUND: No stylesheet rule for .card' },
    ]);
  });
});
