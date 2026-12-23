/** @vitest-environment jsdom */
import { expect, it } from 'vitest';
import { getSourceTagName } from './dom.js';
import { formatHandoff } from './handoff.js';
import type { Handoff } from './types.js';

const base: Handoff = {
  kind: 'pixelagent-handoff',
  schemaVersion: 1,
  url: 'https://preview.example.com/pricing',
  viewport: { width: 1440, height: 900 },
  commit: 'a1b2c3d',
  createdAt: 1766400000000,
  edits: [
    {
      schemaVersion: 1,
      elementSelector: 'button.hero-cta',
      tagName: 'button',
      sourceFile: 'components/Hero.tsx',
      lineNumber: 42,
      targetScope: 'all-instances',
      state: 'normal',
      stylingSystem: 'tailwind',
      changes: [{ property: 'font-size', oldValue: '14px', newValue: '16px' }],
    },
    {
      schemaVersion: 1,
      elementSelector: 'button.hero-cta',
      tagName: 'button',
      sourceFile: 'components/Hero.tsx',
      lineNumber: 42,
      targetScope: 'all-instances',
      state: 'hover',
      stylingSystem: 'tailwind',
      changes: [{ property: 'opacity', oldValue: '1', newValue: '0.8' }],
    },
  ],
  annotations: [{ id: 'n1', selector: 'h1', note: 'wrap in ``` fences?', createdAt: 1 }],
};

function extractJson(md: string): unknown {
  const start = md.lastIndexOf('```json\n') + 8;
  return JSON.parse(md.slice(start, md.lastIndexOf('\n```')));
}

it('puts every edit and note in one bundle that parses back', () => {
  const md = formatHandoff(base);
  expect(md.startsWith('# PixelAgent handoff — 2 edits, 1 note\n')).toBe(true);
  expect(md).toContain('https://preview.example.com/pricing · 1440×900 · commit a1b2c3d');
  expect(md).toContain('1. `button.hero-cta` — components/Hero.tsx:42');
  expect(md).toContain('   - font-size: 14px → 16px');
  expect(md).toContain('2. `button.hero-cta` (hover) — components/Hero.tsx:42');
  expect(extractJson(md)).toEqual(base);
});

it('omits the commit when unknown and says so for a missing source', () => {
  const { commit: _commit, ...rest } = base;
  const md = formatHandoff({
    ...rest,
    edits: [{ ...base.edits[0], sourceFile: null, lineNumber: null }],
    annotations: [],
  });
  expect(md).toContain('# PixelAgent handoff — 1 edit, 0 notes');
  expect(md).toContain('· 1440×900\n');
  expect(md).toContain('1. `button.hero-cta` — source unknown');
});

it('keeps a notes-only handoff free of empty gaps', () => {
  const md = formatHandoff({ ...base, edits: [] });
  expect(md).toContain('commit a1b2c3d\n\n## Notes\n\n### 1. `h1`');
  expect(md).not.toContain('\n\n\n');
});

it('reads the tag of the element that owns the source attribute', () => {
  document.body.innerHTML =
    '<button data-pa-src="a.tsx:3"><span id="in">x</span></button><em id="bare">y</em>';
  expect(getSourceTagName(document.getElementById('in')!)).toBe('button');
  expect(getSourceTagName(document.getElementById('bare')!)).toBe('em');
});
