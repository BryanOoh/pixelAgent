/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { detectOverflow, newFindings } from './detectOverflow';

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

    const pageAlreadyScrolled = [{ element: document.documentElement, kind: 'page-scroll' as const, px: 120 }];
    const later = newFindings(detectOverflow(document.body), pageAlreadyScrolled);
    expect(later.some((f) => f.scrollsPage)).toBe(false);
  });
});
