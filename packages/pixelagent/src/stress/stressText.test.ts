/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { lengthenText, reapplyText, restoreText, stressText } from './stressText';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('lengthenText', () => {
  it('reaches the ratio by repeating the text’s own words and keeps outer whitespace', () => {
    const out = lengthenText('  Save your changes\n', 1.4);
    expect(out.startsWith('  Save your changes ')).toBe(true);
    expect(out.endsWith('\n')).toBe(true);
    expect(out.trim().length).toBeGreaterThanOrEqual(24);
    expect(out.trim().length).toBeLessThanOrEqual(32);
    for (const word of out.trim().split(' ')) {
      expect(['Save', 'your', 'changes']).toContain(word);
    }
    expect(lengthenText('Save your changes', 2).length).toBeGreaterThanOrEqual(34);
  });

  it('extends text without spaces in place, so the script stays unbroken', () => {
    expect(lengthenText('保存する', 2)).toBe('保存する保存する');
  });

  it('leaves empty and whitespace-only text alone', () => {
    expect(lengthenText('', 2)).toBe('');
    expect(lengthenText(' \n\t', 2)).toBe(' \n\t');
  });

  it('leaves text with no letters or digits alone, since symbols do not get longer in translation', () => {
    expect(lengthenText('$', 2)).toBe('$');
    expect(lengthenText(' › ', 2)).toBe(' › ');
    expect(lengthenText('— • —', 1.4)).toBe('— • —');
    expect(lengthenText('12%', 2)).toBe('12%12%');
  });
});

describe('stressText / restoreText', () => {
  it('lengthens host text nodes, skips PixelAgent UI and non-rendered text, and restores exactly', () => {
    document.body.innerHTML =
      '<main><p id="a"> Hello world </p><p id="b"> </p><style>.x { color: red }</style></main>' +
      '<div data-pixelagent-root><span id="own">Toolbar label</span></div>';
    const before = document.body.innerHTML;

    const records = stressText(document.body, 2);

    expect(records).toHaveLength(1);
    expect(document.getElementById('a')!.textContent).toBe(' Hello world Hello world ');
    expect(document.getElementById('own')!.textContent).toBe('Toolbar label');

    restoreText(records);
    expect(document.body.innerHTML).toBe(before);
  });

  it('does not overwrite text the app re-rendered while stressed', () => {
    document.body.innerHTML = '<p id="a">Count 1</p><p id="b">Static label</p>';
    const records = stressText(document.body, 2);

    document.getElementById('a')!.firstChild!.nodeValue = 'Count 2';
    restoreText(records);

    expect(document.getElementById('a')!.textContent).toBe('Count 2');
    expect(document.getElementById('b')!.textContent).toBe('Static label');

    reapplyText(records);
    expect(document.getElementById('a')!.textContent).toBe('Count 2');
    expect(document.getElementById('b')!.textContent).toBe('Static label Static label');
  });
});
