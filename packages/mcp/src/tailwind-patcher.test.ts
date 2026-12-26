import { describe, expect, it } from 'vitest';
import type { PatchContext } from './patch-context.js';
import { patchTailwindLine, toTailwindClass } from './tailwind-patcher.js';

const hover: PatchContext = { state: 'hover', targetScope: 'this-instance' };
const normal: PatchContext = { state: 'normal', targetScope: 'this-instance' };
const focus: PatchContext = { state: 'focus', targetScope: 'this-instance' };

describe('toTailwindClass', () => {
  it('snaps spacing to the default scale', () => {
    expect(toTailwindClass('padding', '16px')).toBe('p-4');
  });

  it('falls back to arbitrary value when off-scale', () => {
    expect(toTailwindClass('padding', '13px')).toBe('p-[13px]');
  });

  it('maps a single gap axis to gap-x / gap-y', () => {
    expect(toTailwindClass('column-gap', '24px')).toBe('gap-x-6');
    const { line } = patchTailwindLine(
      '<div className="grid gap-4 gap-y-2">',
      { property: 'row-gap', oldValue: '8px', newValue: '24px' },
      normal
    );
    expect(line).toBe('<div className="grid gap-4 gap-y-6">');
  });

  it('always uses an arbitrary value for colors', () => {
    expect(toTailwindClass('color', '#0000ff')).toBe('text-[#0000ff]');
  });
});

describe('patchTailwindLine — normal state', () => {
  it('emits the new utility and leaves unrelated utilities alone', () => {
    const line = '<div className="p-2 bg-white">';
    const { line: out, changed } = patchTailwindLine(
      line,
      { property: 'padding', oldValue: '8px', newValue: '16px' },
      normal
    );
    expect(changed).toBe(true);
    expect(out).toContain('bg-white'); // unrelated utility untouched
    expect(out).toBe('<div className="bg-white p-4">');
  });

  it('leaves a breakpoint utility for the same property alone and says so', () => {
    const { line: out, warning } = patchTailwindLine(
      '<div className="p-2 md:p-6">',
      { property: 'padding', oldValue: '8px', newValue: '16px' },
      normal
    );
    expect(out).toBe('<div className="md:p-6 p-4">');
    expect(warning).toMatch(/md:p-6/);
  });
});

describe('patchTailwindLine — pseudo-state (anti-pollution)', () => {
  it('adds a hover: variant WITHOUT touching the resting/normal utility', () => {
    const line = '<button className="text-white p-4">';
    const { line: out, changed } = patchTailwindLine(
      line,
      { property: 'color', oldValue: 'rgb(255,255,255)', newValue: '#0000ff' },
      hover
    );
    expect(changed).toBe(true);
    // The normal-state color class survives — hover must not bleed into resting.
    expect(out).toContain('text-white');
    expect(out).toContain('p-4');
    expect(out).toContain(' hover:text-[#0000ff]');
  });

  it('replaces an existing hover utility for the same property instead of duplicating', () => {
    const line = '<button className="text-white hover:text-red-500 p-4">';
    const { line: out } = patchTailwindLine(
      line,
      { property: 'color', oldValue: 'rgb(255,0,0)', newValue: '#0000ff' },
      hover
    );
    expect(out).toContain('text-white'); // resting kept
    expect(out).not.toContain('text-red-500'); // old hover color replaced
    expect(out).toContain(' hover:text-[#0000ff]');
    // exactly one hover color utility
    expect(out.match(/hover:text-/g)?.length).toBe(1);
  });

  it('uses the focus: variant for the focus state', () => {
    const line = '<button className="bg-white">';
    const { line: out } = patchTailwindLine(
      line,
      { property: 'background-color', oldValue: '#fff', newValue: '#000' },
      focus
    );
    expect(out).toContain('bg-white'); // resting kept
    expect(out).toContain(' focus:bg-[#000]');
  });
});

describe('patchTailwindLine — precision & guards', () => {
  it('editing font-size does not strip a text color utility sharing the text- prefix', () => {
    const line = '<p className="text-blue-500 text-sm">';
    const { line: out } = patchTailwindLine(
      line,
      { property: 'font-size', oldValue: '14px', newValue: '16px' },
      normal
    );
    expect(out).toContain('text-blue-500'); // color survives (precision matcher)
    expect(out).toBe('<p className="text-blue-500 text-base">');
  });

  it('warns and does not change a className that is a JS expression', () => {
    const line = '<div className={cx("p-4", active && "p-8")}>';
    const { changed, warning } = patchTailwindLine(
      line,
      { property: 'padding', oldValue: '16px', newValue: '8px' },
      normal
    );
    expect(changed).toBe(false);
    expect(warning).toMatch(/STYLING_AMBIGUOUS/);
  });

  it('warns when no Tailwind mapping exists for the property', () => {
    const line = '<div className="p-4">';
    const { changed, warning } = patchTailwindLine(
      line,
      { property: 'cursor', oldValue: 'auto', newValue: 'pointer' },
      normal
    );
    expect(changed).toBe(false);
    expect(warning).toMatch(/No Tailwind mapping/);
  });
});
