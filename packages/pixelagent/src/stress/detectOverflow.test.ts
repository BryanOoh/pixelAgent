/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { detectOverflow, groupFindings, newFindings } from './detectOverflow';

type Box = { scrollWidth?: number; clientWidth?: number; scrollHeight?: number; clientHeight?: number };

/** jsdom has no layout: every size reads 0 unless stubbed. */
function size(el: Element, box: Box) {
  for (const [key, value] of Object.entries(box)) {
    Object.defineProperty(el, key, { configurable: true, value });
  }
}

function summary(findings: ReturnType<typeof detectOverflow>) {
  return findings.map((f) => `${f.element.id || f.element.tagName.toLowerCase()}:${f.kind}`);
}

afterEach(() => {
  document.body.innerHTML = '';
  size(document.documentElement, { scrollWidth: 0, clientWidth: 0 });
});

describe('detectOverflow', () => {
  it('classifies by how the box treats overflow and ignores scroll containers and PixelAgent UI', () => {
    document.body.innerHTML =
      '<div id="card">' +
      '<span id="clipped" style="overflow-x: hidden"></span>' +
      '<button id="spill"></button>' +
      '<div id="scroller" style="overflow-x: auto"></div>' +
      '<p id="fits"></p>' +
      '</div>' +
      '<div data-pixelagent-root><div id="own"></div></div>';
    const get = (id: string) => document.getElementById(id)!;
    size(get('clipped'), { scrollWidth: 140, clientWidth: 100 });
    size(get('spill'), { scrollHeight: 60, clientHeight: 40 });
    size(get('scroller'), { scrollWidth: 500, clientWidth: 100 });
    size(get('fits'), { scrollWidth: 100, clientWidth: 100 });
    size(get('own'), { scrollWidth: 500, clientWidth: 100 });

    const findings = detectOverflow(document.body);
    expect(summary(findings)).toEqual(['clipped:clipped', 'spill:spill']);
    expect(findings.map((f) => f.px)).toEqual([40, 20]);
  });

  it('reports page-level horizontal scroll', () => {
    size(document.documentElement, { scrollWidth: 1400, clientWidth: 1280 });
    expect(summary(detectOverflow(document.body))).toEqual(['html:page-scroll']);
  });
});

describe('newFindings', () => {
  it('drops whatever already overflowed at the baseline', () => {
    document.body.innerHTML = '<p id="old" style="overflow-x: hidden"></p><p id="new" style="overflow-x: hidden"></p>';
    size(document.getElementById('old')!, { scrollWidth: 140, clientWidth: 100 });
    const baseline = detectOverflow(document.body);

    size(document.getElementById('new')!, { scrollWidth: 140, clientWidth: 100 });
    expect(summary(newFindings(detectOverflow(document.body), baseline))).toEqual(['new:clipped']);
  });

  it('reports a box that ran over downwards at the baseline and now runs over sideways too', () => {
    document.body.innerHTML = '<div id="tile" style="overflow-x: hidden; overflow-y: hidden"></div>';
    const tile = document.getElementById('tile')!;
    size(tile, { scrollWidth: 100, clientWidth: 100, scrollHeight: 367, clientHeight: 300 });
    const baseline = detectOverflow(document.body);

    size(tile, { scrollWidth: 140 });
    const [found] = newFindings(detectOverflow(document.body), baseline);
    expect([found.element, found.kind, found.px]).toEqual([tile, 'clipped', 40]);
  });

  it('lists a text once when a copy hidden from assistive technology overflows by the same amount', () => {
    document.body.innerHTML =
      '<h1 id="title">Pixels</h1><span aria-hidden="true"><span id="copy">Pixels</span></span>' +
      '<span aria-hidden="true"><span id="art">Mock</span></span>';
    for (const id of ['title', 'copy', 'art']) {
      size(document.getElementById(id)!, { scrollWidth: 179, clientWidth: 100 });
    }
    expect(summary(newFindings(detectOverflow(document.body), []))).toEqual(['title:spill', 'art:spill']);
  });

  it('keeps the innermost new box, not every ancestor it pushes out', () => {
    document.body.innerHTML = '<div id="card"><button id="btn"></button></div>';
    size(document.getElementById('card')!, { scrollWidth: 320, clientWidth: 300 });
    size(document.getElementById('btn')!, { scrollWidth: 140, clientWidth: 100 });

    expect(summary(newFindings(detectOverflow(document.body), []))).toEqual(['btn:spill']);
  });

  it('folds new page scroll into the box that runs past the page edge', () => {
    document.body.innerHTML =
      '<nav id="nav"></nav><p id="other"></p>' +
      '<pre style="overflow-x: auto"><code id="contained"></code></pre>';
    size(document.getElementById('nav')!, { scrollWidth: 1400, clientWidth: 1280 });
    size(document.getElementById('other')!, { scrollHeight: 60, clientHeight: 40 });
    size(document.getElementById('contained')!, { scrollWidth: 1500, clientWidth: 1280 });
    size(document.documentElement, { scrollWidth: 1400, clientWidth: 1280 });

    const found = newFindings(detectOverflow(document.body), []);
    expect(summary(found)).toEqual(['nav:spill', 'other:spill', 'contained:spill']);
    expect(found.map((f) => !!f.scrollsPage)).toEqual([true, false, false]);

    const pageAlreadyScrolled = [{ element: document.documentElement, kind: 'page-scroll' as const, px: 120, x: 120, y: 0 }];
    const later = newFindings(detectOverflow(document.body), pageAlreadyScrolled);
    expect(later.some((f) => f.scrollsPage)).toBe(false);
  });
});

describe('groupFindings', () => {
  it('puts boxes of one name that overflow the same way in one row with the range, and leaves page scroll alone', () => {
    document.body.innerHTML =
      '<span class="n" id="a"></span><span class="n" id="b"></span><span class="n" id="c"></span><h1 id="title"></h1>';
    const at = (id: string) => document.getElementById(id)!;
    const groups = groupFindings(
      [
        { element: at('a'), kind: 'spill', px: 2 },
        { element: at('title'), kind: 'spill', px: 79 },
        { element: at('b'), kind: 'spill', px: 3, scrollsPage: true },
        { element: at('c'), kind: 'clipped', px: 3 },
        { element: document.documentElement, kind: 'page-scroll', px: 40 },
      ],
      (element) => element.className || element.tagName.toLowerCase()
    );
    expect(groups.map((g) => [g.name, g.kind, g.elements.map((e) => e.id), g.min, g.max, g.scrollsPage])).toEqual([
      ['n', 'spill', ['a', 'b'], 2, 3, true],
      ['h1', 'spill', ['title'], 79, 79, false],
      ['n', 'clipped', ['c'], 3, 3, false],
      ['Page', 'page-scroll', [''], 40, 40, false],
    ]);
  });
});
