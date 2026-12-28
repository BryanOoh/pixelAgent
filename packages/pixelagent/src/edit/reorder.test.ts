/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  peekReorder,
  applyOrder,
  blockMoveTarget,
  describeReorder,
  edgePull,
  hitItem,
  isIdentity,
  itemLabel,
  itemRects,
  itemsHost,
  moveItem,
  nearestSlot,
  reorderTarget,
  restoreOrder,
  startItemReorder,
  topEdgeAt,
  startReorder,
} from './reorder';
import { useEditPreview } from './useEditPreview';
import { useReorder } from './useReorder';

afterEach(() => {
  document.body.innerHTML = '';
});

function row(html: string, display = 'flex'): HTMLElement {
  document.body.innerHTML = `<ul style="display:${display}">${html}</ul>`;
  return document.body.firstElementChild as HTMLElement;
}

it('moves one item and shifts the ones it passes', () => {
  expect(moveItem([0, 1, 2, 3], 0, 2)).toEqual([1, 2, 0, 3]);
  expect(moveItem([1, 2, 0, 3], 2, 0)).toEqual([0, 1, 2, 3]);
  expect(isIdentity(moveItem([0, 1, 2], 2, 0))).toBe(false);
  expect(isIdentity([0, 1, 2])).toBe(true);
});

it('picks the slot whose centre is closest to the pointer', () => {
  const slots = [
    { x: 50, y: 20 },
    { x: 150, y: 20 },
    { x: 50, y: 120 },
  ];
  expect(nearestSlot({ x: 140, y: 30 }, slots)).toBe(1);
  expect(nearestSlot({ x: 60, y: 90 }, slots)).toBe(2);
});

it('previews with inline order and puts back exactly what was there', () => {
  const ul = row('<li>a</li><li style="order: 5; color: red">b</li><li>c</li>');
  const [a, b, c] = Array.from(ul.children) as HTMLElement[];

  const reorder = startReorder(ul);
  expect(reorder.children).toEqual([a, c, b]);

  reorder.order = moveItem(reorder.order, 2, 0);
  applyOrder(reorder);
  expect([b, a, c].map((el) => el.style.order)).toEqual(['0', '1', '2']);
  expect(Array.from(ul.children)).toEqual([a, b, c]);

  restoreOrder(reorder);
  expect(a.hasAttribute('style')).toBe(false);
  expect(b.getAttribute('style')).toBe('order: 5; color: red;');
  expect(c.hasAttribute('style')).toBe(false);
});

it('moves the nearest of the element and its ancestors that sits in a flex or grid row', () => {
  const ul = row(
    '<li id="one"><figure id="fig"><img id="pic" alt=""><figcaption id="cap">One</figcaption></figure></li>' +
      '<li id="two"><img id="solo" alt=""></li>'
  );
  const target = (id: string) => reorderTarget(ul.querySelector(`#${id}`)!)?.id;
  expect(target('one')).toBe('one');
  expect(target('solo')).toBe('two');
  expect(target('pic')).toBe('one');
  expect(target('cap')).toBe('one');

  const grid = row('<li><div id="inner" style="display:flex"><b id="a">a</b><b>b</b></div></li><li>x</li>', 'grid');
  expect(reorderTarget(grid.querySelector('#a')!)?.id).toBe('a');
  expect(reorderTarget(grid.querySelector('#inner')!)?.tagName).toBe('LI');

  expect(reorderTarget(row('<li>only</li>').firstElementChild!)).toBeNull();
  expect(reorderTarget(row('<li><b>a</b></li><li>b</li>', 'block').querySelector('b')!)).toBeNull();
  expect(reorderTarget(document.body)).toBeNull();
});

it('never treats PixelAgent UI as a sibling', () => {
  const ul = row('<li>a</li><div data-pixelagent-root><span id="own">x</span></div>');
  expect(reorderTarget(ul.firstElementChild!)).toBeNull();
  expect(reorderTarget(ul.querySelector('#own')!)).toBeNull();
});

it('labels an item by alt, then file name, then text, then selector', () => {
  const ul = row(
    '<li><img alt="Harbor at dusk" src="/a.jpg"></li>' +
      '<li><img src="https://cdn.example.com/photos/ridge.jpg?token=secret&w=800"></li>' +
      `<li>  ${'Long caption '.repeat(6)}</li>` +
      '<li class="spacer"></li>' +
      '<li><img src="data:image/png;base64,AAAA"></li>'
  );
  const labels = Array.from(ul.children).map(itemLabel);
  expect(labels[0]).toBe('Harbor at dusk');
  expect(labels[1]).toBe('ridge.jpg');
  expect(labels[2]).toBe('Long caption Long caption Long caption L');
  expect(labels[3]).toContain('li.spacer');
  expect(labels[4]).not.toContain('AAAA');
});

it('describes a reorder with both indexes and flags one shared source line', () => {
  const mapped = row(
    '<li data-pa-src="src/App.tsx:12">A</li><li data-pa-src="src/App.tsx:12">B</li><li data-pa-src="src/App.tsx:12">C</li>'
  );
  mapped.className = 'photos';
  mapped.setAttribute('data-pa-src', 'src/App.tsx:10');
  const reorder = startReorder(mapped);
  reorder.order = moveItem(reorder.order, 2, 0);

  const described = describeReorder(reorder);
  expect(described).toMatchObject({
    parentSelector: expect.stringContaining('ul.photos'),
    tagName: 'ul',
    sourceFile: 'src/App.tsx',
    lineNumber: 10,
    sharedSource: true,
  });
  expect(described.items.map((i) => [i.label, i.index, i.newIndex, i.lineNumber])).toEqual([
    ['A', 0, 1, 12],
    ['B', 1, 2, 12],
    ['C', 2, 0, 12],
  ]);

  const handWritten = row(
    '<li data-pa-src="src/App.tsx:20">A</li><li data-pa-src="src/App.tsx:21">B</li>'
  );
  expect(describeReorder(startReorder(handWritten)).sharedSource).toBe(false);
  expect(describeReorder(startReorder(row('<li>A</li><li>B</li>'))).sharedSource).toBe(false);
});

it('reorders items a component draws itself by asking it what is under the pointer', () => {
  document.body.innerHTML = `<div data-pa-items='["a.jpg","b.jpg","c.jpg"]' data-pa-src="src/Ring.tsx:9"><canvas></canvas></div><div data-pa-items='["only"]'></div>`;
  const [host, single] = Array.from(document.body.children);
  const drawn: number[][] = [];
  host.addEventListener('pixelagent:hit', (e) => {
    const detail = (e as CustomEvent).detail;
    detail.index = Math.floor(detail.x / 100);
  });
  host.addEventListener('pixelagent:reorder', (e) => drawn.push((e as CustomEvent).detail.order));

  expect(itemsHost(host.firstElementChild!)).toBe(host);
  expect(itemsHost(single)).toBeNull();

  const reorder = startItemReorder(host);
  expect(hitItem(reorder, 250, 0)).toBe(2);
  expect(hitItem(reorder, 950, 0)).toBeNull();

  expect(itemRects(host)).toBeNull();
  const shown = { left: 0, top: 0, width: 100, height: 50 };
  const slanted = { ...shown, points: [[0, 0], [100, 20], [100, 50], [0, 50]] as Array<[number, number]> };
  host.addEventListener('pixelagent:rects', (e) => {
    (e as CustomEvent).detail.rects = [slanted, { ...shown, points: [[0, 'x']] }, { left: 'x' }];
  });
  expect(itemRects(host)).toEqual([slanted, shown, null]);
  expect(topEdgeAt(slanted, 50)).toBe(10);
  expect(topEdgeAt(shown, 50)).toBe(0);

  reorder.order = moveItem(reorder.order, 2, 0);
  applyOrder(reorder);
  restoreOrder(reorder);
  expect(drawn).toEqual([
    [2, 0, 1],
    [0, 1, 2],
  ]);

  const described = describeReorder(reorder);
  expect(described.sharedSource).toBe(true);
  expect(described.items.map((item) => [item.label, item.newIndex, item.lineNumber])).toEqual([
    ['a.jpg', 1, 9],
    ['b.jpg', 2, 9],
    ['c.jpg', 0, 9],
  ]);
});

it('pulls at a side edge only once an item is dragged outwards into it', () => {
  const pull = (x: number, startX: number) => edgePull(x, startX, 0, 1000);
  expect(pull(500, 300)).toBe(0);
  expect(pull(960, 500)).toBe(0.5);
  expect(pull(1200, 500)).toBe(1);
  expect(pull(0, 500)).toBe(-1);
  expect(pull(30, 30)).toBe(0);
  expect(pull(-10, 30)).toBe(-0.5);
});

it('undoes a reorder one step at a time, also after another element is selected', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    configurable: true,
    get(this: HTMLElement) {
      return this.textContent;
    },
  });
  const ul = row('<li>a</li><li>b</li><li>c</li>');
  const [a, b, c] = Array.from(ul.children) as HTMLElement[];
  const { result, rerender } = renderHook(
    (selected: HTMLElement) => {
      const preview = useEditPreview(selected, 'this-instance', 'normal');
      return { preview, reorder: useReorder(selected, true, preview.pushUndo, () => {}) };
    },
    { initialProps: a }
  );
  const press = () =>
    act(() =>
      result.current.reorder.handleProps.onKeyDown({
        key: 'ArrowRight',
        preventDefault() {},
      } as KeyboardEvent)
    );

  press();
  press();
  expect([b, c, a].map((el) => el.style.order)).toEqual(['0', '1', '2']);

  rerender(b);
  act(() => result.current.preview.undo());
  expect([b, a, c].map((el) => el.style.order)).toEqual(['0', '1', '2']);
  expect(result.current.reorder.pending).toHaveLength(1);

  act(() => result.current.preview.undo());
  expect([a, b, c].map((el) => el.hasAttribute('style'))).toEqual([false, false, false]);
  expect(result.current.reorder.pending).toHaveLength(0);
  expect(result.current.preview.canUndo).toBe(false);
});

function page(lines: number[]): HTMLElement[] {
  document.body.innerHTML = `<div data-pa-src="src/App.tsx:3">${lines
    .map((line, i) => `<div data-pa-src="src/App.tsx:${line}">Section ${i}</div>`)
    .join('')}</div>`;
  return Array.from(document.body.firstElementChild!.children) as HTMLElement[];
}

it('moves a block among its siblings in the DOM, and undo and reset put it back', () => {
  const [hero, features, pricing] = page([4, 9, 13]);
  const shown = () => Array.from(hero.parentElement!.children);
  const { result } = renderHook(() => {
    const preview = useEditPreview(hero, 'this-instance', 'normal');
    return { preview, reorder: useReorder(hero, true, preview.pushUndo, () => {}) };
  });
  expect(result.current.reorder.blockMove).toMatchObject({ canMoveUp: false, canMoveDown: true });

  act(() => result.current.reorder.blockMove!.move(1));
  act(() => result.current.reorder.blockMove!.move(1));
  expect(shown()).toEqual([features, pricing, hero]);
  expect(result.current.reorder.blockMove).toMatchObject({ canMoveUp: true, canMoveDown: false });
  expect(result.current.reorder.pending).toHaveLength(1);
  expect(
    describeReorder(result.current.reorder.pending[0]).items.map((item) => [
      item.lineNumber,
      item.newIndex,
    ])
  ).toEqual([
    [4, 2],
    [9, 0],
    [13, 1],
  ]);

  act(() => result.current.preview.undo());
  expect(shown()).toEqual([features, hero, pricing]);

  act(() => result.current.reorder.reset());
  expect(shown()).toEqual([hero, features, pricing]);
  expect(result.current.reorder.pending).toHaveLength(0);
  expect(hero.hasAttribute('style')).toBe(false);
});

it('offers no block move when the siblings share a source line or one has none', () => {
  expect(blockMoveTarget(page([4, 4])[0])).toBeNull();
  const [first, second] = page([4, 9]);
  second.removeAttribute('data-pa-src');
  expect(blockMoveTarget(first)).toBeNull();
  expect(blockMoveTarget(page([4, 9])[0])).not.toBeNull();
});

it('scrolls with a moved block so it stays where it was on screen', () => {
  const [hero, features] = page([4, 9]);
  const top = (el: Element) => Array.from(hero.parentElement!.children).indexOf(el) * 300;
  for (const el of [hero, features]) {
    el.getBoundingClientRect = () => ({ top: top(el), left: 0 }) as DOMRect;
  }
  const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
  const { result } = renderHook(() => useReorder(hero, true, () => {}, () => {}));

  act(() => result.current.blockMove!.move(1));
  expect(scrollBy).toHaveBeenCalledWith({ top: 300, behavior: 'instant' });
  scrollBy.mockRestore();
});

it('drags a block past the siblings whose middle the pointer crosses, as one undo step', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const [hero, features, pricing] = page([4, 9, 13]);
  const shown = () => Array.from(hero.parentElement!.children);
  for (const el of [hero, features, pricing]) {
    el.getBoundingClientRect = () =>
      ({ top: shown().indexOf(el) * 300, left: 0, width: 800, height: 300 }) as DOMRect;
    el.animate = () =>
      ({ cancel() {}, effect: { setKeyframes() {} }, playState: 'finished' }) as unknown as Animation;
  }
  const { result } = renderHook(() => {
    const preview = useEditPreview(hero, 'this-instance', 'normal');
    return { preview, reorder: useReorder(hero, true, preview.pushUndo, () => {}) };
  });
  const pointer = (type: string, clientY: number) =>
    act(() => {
      window.dispatchEvent(
        Object.assign(new MouseEvent(type, { clientX: 20, clientY }), { pointerId: 1 })
      );
    });

  act(() =>
    result.current.reorder.blockMove!.dragProps.onPointerDown({
      button: 0,
      pointerId: 1,
      clientX: 20,
      clientY: 150,
      preventDefault() {},
    } as PointerEvent)
  );
  pointer('pointermove', 500);
  expect(shown()).toEqual([features, hero, pricing]);
  pointer('pointermove', 800);
  pointer('pointerup', 800);
  expect(shown()).toEqual([features, pricing, hero]);
  expect(result.current.reorder.pending).toHaveLength(1);

  act(() => result.current.preview.undo());
  expect(shown()).toEqual([hero, features, pricing]);
});

it('peeks at the original order and puts the pending one back, for both kinds of preview', () => {
  const parent = document.createElement('ul');
  const [a, b, c] = ['a', 'b', 'c'].map((id) => Object.assign(document.createElement('li'), { id }));
  parent.append(a, b, c);
  a.style.order = '2';
  b.style.order = '1';
  const byOrder = { parent, children: [a, b, c], previous: ['', '', ''], order: [1, 0, 2] };
  let putBack = peekReorder(byOrder);
  expect([a.style.order, b.style.order]).toEqual(['', '']);
  putBack();
  expect([a.style.order, b.style.order]).toEqual(['2', '1']);

  parent.append(c, a, b);
  putBack = peekReorder({ ...byOrder, order: [2, 0, 1], movesNodes: true });
  expect([...parent.children]).toEqual([a, b, c]);
  putBack();
  expect([...parent.children]).toEqual([c, a, b]);
});
