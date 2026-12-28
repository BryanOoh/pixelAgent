import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Handoff, HandoffEdit, HandoffReorder } from '@pixelagent/shared';
import { applyHandoff } from './apply-handoff.js';

const CARD = `import { useState } from 'react';

export function Card() {
  return (
    <section>
      <button style={{ padding: '8px' }}>Save</button>
      <a href="/x">More</a>
      <Button>Go</Button>
    </section>
  );
}
`;

let root: string;
const cardPath = () => join(root, 'src/Card.tsx');

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'pa-handoff-'));
  await mkdir(join(root, 'src'));
  await writeFile(cardPath(), CARD, 'utf-8');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function edit(line: number, tagName: string, over: Partial<HandoffEdit> = {}): HandoffEdit {
  return {
    schemaVersion: 1,
    elementSelector: tagName,
    tagName,
    sourceFile: 'src/Card.tsx',
    lineNumber: line,
    targetScope: 'this-instance',
    state: 'normal',
    stylingSystem: 'inline',
    changes: [{ property: 'color', oldValue: 'black', newValue: 'red' }],
    ...over,
  };
}

it('lands every edit when an earlier one adds a sidecar import', async () => {
  const { results } = await applyHandoff(root, {
    edits: [
      edit(6, 'button', { state: 'hover' }),
      edit(7, 'a', { state: 'hover' }),
      edit(8, 'button'),
    ],
  });
  expect(results.map((r) => r.ok)).toEqual([true, true, true]);
  const out = await readFile(cardPath(), 'utf-8');
  expect(out).toMatch(/<button[^>]*className="pa-[^"]+"/);
  expect(out).toMatch(/<a [^>]*className="pa-[^"]+"/);
  expect(out).toMatch(/<Button style=\{\{ color: 'red' \}\}>Go<\/Button>/);
  expect(out).not.toMatch(/<section[^>]*(style|className)=/);
});

it('writes nothing to a file when one of its lines holds a different tag', async () => {
  const { results } = await applyHandoff(root, { edits: [edit(6, 'button'), edit(7, 'p')] });
  expect(results.every((r) => !r.ok)).toBe(true);
  expect((results[1] as { error: string }).error).toContain('PATCH_CONFLICT');
  expect(await readFile(cardPath(), 'utf-8')).toBe(CARD);
});

it('accepts a component line for a DOM tag', async () => {
  const { results } = await applyHandoff(root, { edits: [edit(8, 'button')] });
  expect(results[0].ok).toBe(true);
});

it('fails an edit with no source on its own', async () => {
  const { results } = await applyHandoff(root, {
    edits: [edit(7, 'a', { sourceFile: null, lineNumber: null }), edit(7, 'a')],
  });
  expect(results.map((r) => r.ok)).toEqual([false, true]);
  expect((results[0] as { error: string }).error).toContain('SOURCE_NOT_FOUND');
});

it('refuses a source file outside the project', async () => {
  const { results } = await applyHandoff(root, {
    edits: [edit(1, 'a', { sourceFile: '../evil.tsx' })],
  });
  expect(results[0].ok).toBe(false);
});

const PAGE = `export function Page() {
  return (
    <section>
      <h2>Title</h2>
      <button>Save</button>
      <p>
        Hello world
        foo bar
      </p>
      <span className={cn('x')}>Tag</span>
      <li><a href="/x">More</a></li>
    </section>
  );
}
`;
const pagePath = () => join(root, 'src/Page.tsx');
const pageEdit = (line: number, tagName: string, over: Partial<HandoffEdit> = {}) =>
  edit(line, tagName, { sourceFile: 'src/Page.tsx', ...over });

it('styles the right element after a text edit below it changed the line count', async () => {
  await writeFile(pagePath(), PAGE, 'utf-8');
  const { results } = await applyHandoff(root, {
    edits: [
      pageEdit(6, 'p', {
        changes: [{ property: 'textContent', oldValue: 'Hello world foo bar', newValue: 'Hi' }],
      }),
      pageEdit(5, 'button'),
    ],
  });
  expect(results.map((r) => r.ok)).toEqual([true, true]);
  const out = await readFile(pagePath(), 'utf-8');
  expect(out).toContain(`<button style={{ color: 'red' }}>Save</button>`);
  expect(out).toContain('<h2>Title</h2>');
});

it('restores the file when an edit that passed the line check patches nothing', async () => {
  await writeFile(pagePath(), PAGE, 'utf-8');
  const { results } = await applyHandoff(root, {
    edits: [
      pageEdit(11, 'li'),
      pageEdit(10, 'span', { stylingSystem: 'tailwind', targetScope: 'all-instances' }),
    ],
  });
  expect(results.map((r) => r.ok)).toEqual([false, false]);
  expect(await readFile(pagePath(), 'utf-8')).toBe(PAGE);
});

it('treats two spellings of one path as one file', async () => {
  const { results } = await applyHandoff(root, {
    edits: [
      edit(6, 'button', { state: 'hover' }),
      edit(7, 'a', { state: 'hover', sourceFile: './src/Card.tsx' }),
    ],
  });
  expect(results.map((r) => r.ok)).toEqual([true, true]);
  expect(await readFile(cardPath(), 'utf-8')).toMatch(/<a [^>]*className="pa-[^"]+"/);
});

it('refuses a line whose first element is not the one edited', async () => {
  await writeFile(pagePath(), PAGE, 'utf-8');
  const { results } = await applyHandoff(root, { edits: [pageEdit(11, 'a')] });
  expect((results[0] as { error: string }).error).toContain('PATCH_CONFLICT');
  expect(await readFile(pagePath(), 'utf-8')).toBe(PAGE);
});

it('rejects values that could write code, and files that are not JSX', async () => {
  await writeFile(join(root, 'package.json'), '{\n  "name": "<a>"\n}\n', 'utf-8');
  const { results } = await applyHandoff(root, {
    edits: [
      edit(7, 'a', {
        changes: [{ property: 'color', oldValue: 'black', newValue: "red' }} onClick={() => x()} a={{ b: '" }],
      }),
      edit(7, 'a', { changes: [{ property: 'on-click={x}', oldValue: '', newValue: 'red' }] }),
      edit(2, 'a', { sourceFile: 'package.json' }),
    ],
  });
  expect(results.map((r) => r.ok)).toEqual([false, false, false]);
  expect(results.every((r) => !r.ok && r.error.startsWith('INVALID_EDIT'))).toBe(true);
  expect(await readFile(cardPath(), 'utf-8')).toBe(CARD);
});

it('keeps a source warning when the same edit also patches a stylesheet', async () => {
  await writeFile(join(root, 'src/index.css'), '.btn {\n  color: black;\n}\n', 'utf-8');
  const { results } = await applyHandoff(root, {
    edits: [
      edit(6, 'button', {
        elementSelector: 'button.btn',
        stylingSystem: 'global-css',
        changes: [
          { property: 'textContent', oldValue: 'Save', newValue: 'Send' },
          { property: 'value', oldValue: '', newValue: 'x' },
          { property: 'color', oldValue: 'black', newValue: 'red' },
        ],
      }),
    ],
  });
  const [first] = results;
  if (!first.ok) throw new Error(first.error);
  expect(first.result.warnings).toEqual(['Could not locate value attribute on line 6']);
  expect(first.result.patchedFile).toBe('src/index.css');
  expect(await readFile(cardPath(), 'utf-8')).toContain('>Send</button>');
  expect(await readFile(join(root, 'src/index.css'), 'utf-8')).toMatch(/color:\s*red/);
});

it('applies the edits, then the reorder', async () => {
  const handoff: Handoff = {
    kind: 'pixelagent-handoff',
    schemaVersion: 1,
    url: 'https://preview.example.com/',
    viewport: { width: 1440, height: 900 },
    createdAt: 1,
    edits: [edit(6, 'button')],
    reorders: [
      {
        parentSelector: 'section',
        tagName: 'section',
        sourceFile: 'src/Card.tsx',
        lineNumber: 5,
        sharedSource: false,
        items: [
          { index: 0, newIndex: 1, label: 'Save', sourceFile: 'src/Card.tsx', lineNumber: 6 },
          { index: 1, newIndex: 0, label: 'More', sourceFile: 'src/Card.tsx', lineNumber: 7 },
          { index: 2, newIndex: 2, label: 'Go', sourceFile: 'src/Card.tsx', lineNumber: 8 },
        ],
      },
    ],
    annotations: [],
  };

  const { results, reorders } = await applyHandoff(root, handoff);

  expect(results.map((r) => r.ok)).toEqual([true]);
  expect(reorders.map((r) => r.ok)).toEqual([true]);
  const out = await readFile(cardPath(), 'utf-8');
  expect(out.indexOf('More')).toBeLessThan(out.indexOf('Save'));
  expect(out).toContain("color: 'red'");
});

const LANDING = `export function Landing() {
  return (
    <main>
      <section className="hero">
        <h1>Hero</h1>
      </section>

      {/* Features */}
      <section className="features">
        <p>Features</p>
      </section>

      <section className="pricing">
        <p>Pricing</p>
      </section>
      <footer>
        {links.map((link) => (
          <a key={link}>{link}</a>
        ))}
      </footer>
    </main>
  );
}
`;
const LANDING_LINES = [4, 9, 13, 16];
const landingPath = () => join(root, 'src/Landing.tsx');

/** A reorder of the children at `lines`; `order[position]` is the original index shown there. */
function reorder(
  order: number[],
  over: Partial<HandoffReorder> = {},
  lines = LANDING_LINES
): HandoffReorder {
  return {
    parentSelector: 'main',
    tagName: 'main',
    sourceFile: 'src/Landing.tsx',
    lineNumber: 3,
    sharedSource: false,
    items: lines.map((lineNumber, index) => ({
      index,
      newIndex: order.indexOf(index),
      label: `item ${index}`,
      sourceFile: 'src/Landing.tsx',
      lineNumber,
    })),
    ...over,
  };
}

function blocksIn(source: string): string[] {
  return [...source.matchAll(/^ {6}<(?:section className="(\w+)|(footer))/gm)].map(
    (match) => match[1] ?? match[2]
  );
}

it('swaps two adjacent sections, the comment above one travelling with it', async () => {
  await writeFile(landingPath(), LANDING, 'utf-8');
  const { reorders } = await applyHandoff(root, { edits: [], reorders: [reorder([1, 0, 2, 3])] });
  expect(reorders).toEqual([
    { index: 0, ok: true, patchedFile: 'src/Landing.tsx', linesChanged: [4, 5, 6, 7, 8, 9, 10] },
  ]);
  expect(await readFile(landingPath(), 'utf-8')).toBe(
    LANDING.replace(
      /      <section className="hero">[^]*?Features<\/p>\n      <\/section>\n/,
      `      {/* Features */}
      <section className="features">
        <p>Features</p>
      </section>

      <section className="hero">
        <h1>Hero</h1>
      </section>
`
    )
  );
});

it('moves a section past two others and loses no line', async () => {
  await writeFile(landingPath(), LANDING, 'utf-8');
  const { reorders } = await applyHandoff(root, { edits: [], reorders: [reorder([1, 2, 0, 3])] });
  expect(reorders[0].ok).toBe(true);
  const out = await readFile(landingPath(), 'utf-8');
  expect(blocksIn(out)).toEqual(['features', 'pricing', 'hero', 'footer']);
  expect(out.split('\n').sort()).toEqual(LANDING.split('\n').sort());
  expect(out).toContain('      </section>\n\n      <section className="hero">');
});

it('moves a section after an edit in the same handoff added an import above it', async () => {
  await writeFile(landingPath(), LANDING, 'utf-8');
  const { results, reorders } = await applyHandoff(root, {
    edits: [edit(13, 'section', { sourceFile: 'src/Landing.tsx', state: 'hover' })],
    reorders: [reorder([1, 0, 2, 3])],
  });
  expect(results[0].ok).toBe(true);
  expect(reorders[0].ok).toBe(true);
  expect(blocksIn(await readFile(landingPath(), 'utf-8'))).toEqual([
    'features',
    'hero',
    'pricing',
    'footer',
  ]);
});

const ONE_LINE_END = `export const Row = () => (
  <p>
    <b>a</b>
    <i>b</i></p>
);
`;

it.each<[string, string, string, HandoffReorder]>([
  [
    'the siblings come from a .map()',
    LANDING,
    'REORDER_UNSUPPORTED',
    reorder([1, 0], { tagName: 'footer', lineNumber: 16, sharedSource: true }, [18, 18]),
  ],
  [
    'a sibling comes from another file',
    LANDING,
    'REORDER_UNSUPPORTED',
    ((r) => ((r.items[1].sourceFile = 'src/Card.tsx'), r))(reorder([1, 0, 2, 3])),
  ],
  [
    'the file changed since the locations were read',
    `// a new first line\n${LANDING}`,
    'PATCH_CONFLICT',
    reorder([1, 0, 2, 3]),
  ],
  [
    'an element does not end on a line of its own',
    ONE_LINE_END,
    'REORDER_UNSUPPORTED',
    reorder([1, 0], { tagName: 'p', lineNumber: 2 }, [3, 4]),
  ],
])('refuses and leaves the file untouched when %s', async (_, source, code, move) => {
  await writeFile(landingPath(), source, 'utf-8');
  const { reorders } = await applyHandoff(root, { edits: [], reorders: [move] });
  expect(reorders).toEqual([
    { index: 0, ok: false, error: { code, message: expect.any(String), retryable: false } },
  ]);
  expect(await readFile(landingPath(), 'utf-8')).toBe(source);
});

it('writes a grid span on a Tailwind element as its class, not as an inline style', async () => {
  await writeFile(cardPath(), CARD.replace('<a href="/x">', '<a href="/x" className="col-span-2 p-4">'), 'utf-8');
  const { results } = await applyHandoff(root, {
    edits: [
      edit(7, 'a', {
        stylingSystem: 'tailwind',
        changes: [{ property: 'grid-column', oldValue: 'span 2', newValue: 'span 3' }],
      }),
    ],
  });
  expect(results.map((r) => r.ok)).toEqual([true]);
  expect(await readFile(cardPath(), 'utf-8')).toContain('<a href="/x" className="p-4 col-span-3">More</a>');
});
