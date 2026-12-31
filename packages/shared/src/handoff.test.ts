/** @vitest-environment jsdom */
import { expect, it } from 'vitest';
import { getSourceTagName } from './dom.js';
import { formatHandoff, formatUnwritten } from './handoff.js';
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

it('names the @media an edit is scoped to', () => {
  const md = formatHandoff({
    ...base,
    edits: [{ ...base.edits[1], media: '(min-width: 900px)' }],
  });
  expect(md).toContain('1. `button.hero-cta` (hover) @media (min-width: 900px) — components/Hero.tsx:42');
});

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

  const made = formatHandoff({
    ...base,
    edits: [{ ...base.edits[0], sourceFile: null, lineNumber: null, madeAt: 'app/Room.tsx:646' }],
  });
  expect(made).toContain('1. `button.hero-cta` — app/Room.tsx:646');
});

it('keeps a notes-only handoff free of empty gaps', () => {
  const md = formatHandoff({ ...base, edits: [] });
  expect(md).toContain('commit a1b2c3d\n\n## Notes\n\n### 1. `h1`');
  expect(md).not.toContain('\n\n\n');
});

it('lists a reorder in its new order between the edits and the notes', () => {
  const item = (index: number, newIndex: number, label: string) => ({
    index,
    newIndex,
    label,
    sourceFile: 'src/Gallery.tsx',
    lineNumber: 12,
  });
  const withReorder: Handoff = {
    ...base,
    reorders: [
      {
        parentSelector: 'ul.photos',
        tagName: 'ul',
        sourceFile: 'src/Gallery.tsx',
        lineNumber: 10,
        sharedSource: true,
        items: [item(0, 1, 'Harbor'), item(1, 2, 'Ridge'), item(2, 0, 'Lake')],
      },
    ],
  };
  const md = formatHandoff(withReorder);
  expect(md.startsWith('# PixelAgent handoff — 2 edits, 1 reorder, 1 note\n')).toBe(true);
  expect(md).toContain(
    '   - opacity: 1 → 0.8\n\n' +
      'Reorder `ul.photos` — src/Gallery.tsx:10\n' +
      '   1. Lake (was 3)\n' +
      '   2. Harbor (was 1)\n' +
      '   3. Ridge (was 2)\n' +
      '   Every item comes from one source line (src/Gallery.tsx:12), so the order is probably set by data.\n\n' +
      '## Notes'
  );
  expect(extractJson(md)).toEqual(withReorder);

  const handWritten = formatHandoff({
    ...withReorder,
    edits: [],
    annotations: [],
    reorders: [
      { ...withReorder.reorders![0], sharedSource: false, items: [item(0, 1, 'A'), item(1, 0, 'B'), item(2, 2, 'C')] },
    ],
  });
  expect(handWritten).toContain('# PixelAgent handoff — 0 edits, 1 reorder, 0 notes');
  expect(handWritten).toContain('   3. C\n\n```json');
  expect(handWritten).not.toContain('probably set by data');
  expect(handWritten).not.toContain('\n\n\n');
});

it('reads the tag of the element that owns the source attribute', () => {
  document.body.innerHTML =
    '<button data-pa-src="a.tsx:3"><span id="in">x</span></button><em id="bare">y</em>';
  expect(getSourceTagName(document.getElementById('in')!)).toBe('button');
  expect(getSourceTagName(document.getElementById('bare')!)).toBe('em');
});

it('lists only the unwritten changes with their reason and no file contents', () => {
  const md = formatUnwritten([
    {
      ...base.edits[0],
      container: '(min-width: 560px)',
      changes: [
        {
          property: 'grid-column',
          oldValue: 'span 2',
          newValue: 'span 3',
          reason: 'No Tailwind variant for this container query',
        },
      ],
    },
  ]);
  expect(md).toBe(
    [
      '# PixelAgent — 1 change not written to source',
      '',
      'Make these changes in the source.',
      '',
      '1. `button.hero-cta` @container (min-width: 560px) — components/Hero.tsx:42',
      '   - grid-column: span 2 → span 3',
      '     Not written: No Tailwind variant for this container query',
    ].join('\n')
  );
});
