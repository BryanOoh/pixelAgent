import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { HandoffEdit } from '@pixelagent/shared';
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
