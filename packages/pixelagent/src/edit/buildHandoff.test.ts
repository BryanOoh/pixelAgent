/** @vitest-environment jsdom */
import { expect, it } from 'vitest';
import type { ElementState, StyleChange } from '@pixelagent/shared';
import { buildHandoff } from './buildHandoff';
import { moveItem, startReorder } from './reorder';

const change = (property: string): StyleChange[] => [
  { property, oldValue: '1px', newValue: '2px' },
];
const note = { id: 'n1', selector: 'h1', note: 'tighter', createdAt: 1 };

it('collects every pending element and state into one handoff', () => {
  document.head.innerHTML = '<meta name="pixelagent-commit" content="a1b2c3d">';
  document.body.innerHTML =
    '<button class="cta" data-pa-src="src/Hero.tsx:42">Go</button>' +
    '<p class="lead" data-pa-src="src/Hero.tsx:50">Hi</p>';
  const btn = document.querySelector('button')!;
  const p = document.querySelector('p')!;
  const pending = new Map<Element, Map<ElementState, StyleChange[]>>([
    [
      btn,
      new Map<ElementState, StyleChange[]>([
        ['normal', change('padding')],
        ['hover', change('margin')],
      ]),
    ],
    [
      p,
      new Map<ElementState, StyleChange[]>([
        ['normal', change('gap')],
        ['focus', []],
      ]),
    ],
  ]);

  const handoff = buildHandoff(pending, [note], 'all-instances')!;

  expect(handoff.kind).toBe('pixelagent-handoff');
  expect(handoff.commit).toBe('a1b2c3d');
  expect(handoff.edits.map((e) => [e.tagName, e.state, e.sourceFile, e.lineNumber])).toEqual([
    ['button', 'normal', 'src/Hero.tsx', 42],
    ['button', 'hover', 'src/Hero.tsx', 42],
    ['p', 'normal', 'src/Hero.tsx', 50],
  ]);
  expect(handoff.edits.every((e) => e.targetScope === 'all-instances')).toBe(true);
  expect(handoff.annotations).toEqual([note]);
});

it('returns null with nothing pending and no notes, and leaves commit off without the meta tag', () => {
  document.head.innerHTML = '';
  expect(buildHandoff(new Map(), [], 'all-instances')).toBeNull();
  expect('commit' in buildHandoff(new Map(), [note], 'all-instances')!).toBe(false);
});

it('builds a handoff from a reorder alone and leaves reorders off when there are none', () => {
  document.body.innerHTML =
    '<ul style="display:flex" data-pa-src="src/Gallery.tsx:8">' +
    '<li data-pa-src="src/Gallery.tsx:10"><img alt="Harbor" src="/h.jpg"></li>' +
    '<li data-pa-src="src/Gallery.tsx:10"><img src="/img/ridge.jpg?v=2"></li>' +
    '</ul>';
  const reorder = startReorder(document.querySelector('ul')!);
  reorder.order = moveItem(reorder.order, 1, 0);

  const handoff = buildHandoff(new Map(), [], 'all-instances', [reorder])!;

  expect(handoff.edits).toEqual([]);
  expect(handoff.reorders).toHaveLength(1);
  expect(handoff.reorders![0]).toMatchObject({ tagName: 'ul', lineNumber: 8, sharedSource: true });
  expect(handoff.reorders![0].items.map((i) => [i.label, i.index, i.newIndex])).toEqual([
    ['Harbor', 0, 1],
    ['ridge.jpg', 1, 0],
  ]);
  expect('reorders' in buildHandoff(new Map(), [note], 'all-instances')!).toBe(false);
});

it('leaves the query string and hash out of the url', () => {
  history.replaceState(null, '', '/pricing?_share=secret#top');
  expect(buildHandoff(new Map(), [note], 'all-instances')!.url).toBe(
    `${location.origin}/pricing`
  );
});

it('hands a grid span over for the one item it was dragged on', () => {
  document.body.innerHTML = '<div class="card"></div><div class="card"></div>';
  const card = document.querySelector('.card')!;
  const pending = new Map<Element, Map<ElementState, StyleChange[]>>([
    [card, new Map<ElementState, StyleChange[]>([['normal', [...change('gap'), ...change('grid-column')]]])],
  ]);

  const { edits } = buildHandoff(pending, [], 'all-instances')!;

  expect(edits.map((e) => [e.targetScope, e.changes[0].property])).toEqual([
    ['all-instances', 'gap'],
    ['this-instance', 'grid-column'],
  ]);
  expect(edits[1].elementSelector).not.toBe(edits[0].elementSelector);
});
