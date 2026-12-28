import { expect, it } from 'vitest';
import { formatHandoffPrBody } from './handoff-pr.js';
import type { Handoff, HandoffEdit } from './types.js';

function edit(over: Partial<HandoffEdit> = {}): HandoffEdit {
  return {
    schemaVersion: 1,
    elementSelector: 'button.hero-cta',
    tagName: 'button',
    sourceFile: 'components/Hero.tsx',
    lineNumber: 42,
    targetScope: 'all-instances',
    state: 'normal',
    stylingSystem: 'tailwind',
    changes: [{ property: 'font-size', oldValue: '14px', newValue: '16px' }],
    ...over,
  };
}

const base: Handoff = {
  kind: 'pixelagent-handoff',
  schemaVersion: 1,
  url: 'https://preview.example.com/pricing',
  viewport: { width: 1440, height: 900 },
  commit: 'a1b2c3d',
  createdAt: 1766400000000,
  edits: [
    edit(),
    edit({ state: 'hover', changes: [{ property: 'opacity', oldValue: '1', newValue: '0.8' }] }),
    edit({ elementSelector: 'a.more', tagName: 'a', sourceFile: 'components/Footer.tsx', lineNumber: 7 }),
  ],
  annotations: [{ id: 'n1', selector: 'h1', note: 'Too tight on mobile.\n## Applied', createdAt: 1 }],
};

const mixed = [
  { index: 0, ok: true as const, result: { success: true } },
  { index: 1, ok: true as const, result: { success: true } },
  {
    index: 2,
    ok: false as const,
    error: 'PATCH_CONFLICT: line 7 of components/Footer.tsx does not open <a>',
  },
];

it('separates applied edits, failed edits and the reviewer notes', () => {
  const md = formatHandoffPrBody(base, mixed);
  const [summary] = md.split('\n');
  expect(summary).toBe(
    'Applies 2 of 3 edits from `https://preview.example.com/pricing` at 1440×900, commit `a1b2c3d`.'
  );

  const applied = md.slice(md.indexOf('## Applied'), md.indexOf('## Not applied'));
  expect(applied).toContain('### `components/Hero.tsx`');
  expect(applied).toContain('| `button.hero-cta` | `font-size`: `14px` → `16px` |');
  expect(applied).toContain('| `button.hero-cta` (hover) | `opacity`: `1` → `0.8` |');
  expect(applied).not.toContain('a.more');

  const failed = md.slice(md.indexOf('## Not applied'), md.indexOf("## Reviewer's notes"));
  expect(failed).toContain('`a.more`');
  expect(failed).toContain('`components/Footer.tsx:7`');
  expect(failed).toContain('`PATCH_CONFLICT: line 7 of components/Footer.tsx does not open <a>`');

  const notes = md.slice(md.indexOf("## Reviewer's notes"));
  expect(notes).toContain('> Too tight on mobile.\n> ## Applied');
  expect(md.trimEnd().endsWith('Produced from a PixelAgent handoff.')).toBe(true);
  expect(md).not.toContain('"kind"');
  expect(md).not.toContain('```');
});

it('lists apply warnings under the file of the edit that raised them', () => {
  const md = formatHandoffPrBody(base, [
    { index: 0, ok: true, result: {} },
    { index: 1, ok: true, result: { warnings: ['No Tailwind class for opacity 0.8 on line 42'] } },
    mixed[2],
  ]);
  const hero = md.slice(md.indexOf('### `components/Hero.tsx`'), md.indexOf('## Not applied'));
  expect(hero).toContain(
    'Warnings from applying:\n\n- `button.hero-cta` (hover): `No Tailwind class for opacity 0.8 on line 42`'
  );
  expect(formatHandoffPrBody(base, mixed)).not.toContain('Warnings');
});

it('names the stylesheet when an edit was written there instead of the source file', () => {
  const md = formatHandoffPrBody({ ...base, edits: base.edits.slice(0, 2) }, [
    { index: 0, ok: true, result: { patchedFile: 'components/Hero.module.css' } },
    { index: 1, ok: true, result: { patchedFile: 'components/Hero.tsx' } },
  ]);
  expect(md).toContain(
    '| `button.hero-cta` | `font-size`: `14px` → `16px`; style changes written to `components/Hero.module.css` |'
  );
  expect(md).toContain('| `button.hero-cta` (hover) | `opacity`: `1` → `0.8` |');
});

it('keeps a pipe or backtick in a value inside its cell and code span', () => {
  const md = formatHandoffPrBody(
    {
      ...base,
      edits: [
        edit({
          elementSelector: 'a[lang|="en"]',
          changes: [
            { property: 'content', oldValue: 'a`b', newValue: 'x | y\nz' },
            { property: 'value', oldValue: '', newValue: 'x' },
          ],
        }),
      ],
      annotations: [],
    },
    [{ index: 0, ok: true }]
  );
  const row = md.split('\n').find((line) => line.startsWith('| `a[lang'));
  expect(row).toBe('| `a[lang\\|="en"]` | `content`: `` a`b `` → `x \\| y z`; `value`: (empty) → `x` |');
});

it('leaves the commit out of the summary when the handoff has none', () => {
  const { commit: _commit, ...rest } = base;
  const md = formatHandoffPrBody(rest, mixed);
  expect(md.split('\n')[0]).toBe(
    'Applies 2 of 3 edits from `https://preview.example.com/pricing` at 1440×900.'
  );
});

it('ignores handoff fields it does not know and counts a missing result as not applied', () => {
  const withExtra = { ...base, regroups: [{ parent: 'ul.cards', order: [2, 0, 1] }] };
  const md = formatHandoffPrBody(withExtra, mixed.slice(0, 2));
  expect(md).not.toContain('regroups');
  expect(md).not.toContain('ul.cards');
  expect(md).toContain('Applies 2 of 3 edits');
  expect(md).toContain('`a.more`');
  expect(md).toContain('no result reported for this edit');
});

it('lists each reorder with its old and new order and whether this pull request makes it', () => {
  const reorder = (parentSelector: string, lineNumber: number, labels: string[]) => ({
    parentSelector,
    tagName: 'ul',
    sourceFile: 'components/Cards.tsx',
    lineNumber,
    sharedSource: false,
    items: labels.map((label, index) => ({
      index,
      newIndex: (index + 1) % labels.length,
      label,
      sourceFile: 'components/Cards.tsx',
      lineNumber: lineNumber + 1 + index,
    })),
  });
  const handoff = {
    ...base,
    reorders: [reorder('ul.cards', 10, ['Pro', 'Team | Plus', '']), reorder('ul.logos', 30, ['A', 'B'])],
  };

  const md = formatHandoffPrBody(handoff, mixed, [0]);
  expect(md.split('\n')[0]).toBe(
    'Applies 2 of 3 edits and 1 of 2 reorders from `https://preview.example.com/pricing` at 1440×900, commit `a1b2c3d`.'
  );
  const section = md.slice(md.indexOf('## Reorders'), md.indexOf("## Reviewer's notes"));
  expect(section).toContain(
    [
      '- `ul.cards`, `components/Cards.tsx:10`: changed in this pull request',
      '  - Before: `Pro`, `Team | Plus`, (empty)',
      '  - After: (empty), `Pro`, `Team | Plus`',
      '- `ul.logos`, `components/Cards.tsx:30`: not changed in this pull request',
      '  - Before: `A`, `B`',
      '  - After: `B`, `A`',
    ].join('\n')
  );

  expect(formatHandoffPrBody(handoff, mixed)).toContain('and 0 of 2 reorders');
  expect(formatHandoffPrBody(base, mixed)).not.toContain('Reorders');
});
