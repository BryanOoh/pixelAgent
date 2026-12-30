import { describe, expect, it } from 'vitest';
import type { PatchContext } from './patch-context.js';
import { patchTailwindLine, replaceTailwindUtility, toTailwindClass } from './tailwind-patcher.js';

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

  it('writes a colour token as a var() arbitrary value typed as a colour', () => {
    expect(toTailwindClass('color', 'var(--color-ink)')).toBe('text-[color:var(--color-ink)]');
    expect(toTailwindClass('border-color', 'var(--color-ink)')).toBe('border-[color:var(--color-ink)]');
    expect(toTailwindClass('background-color', 'var(--color-ink)')).toBe('bg-[color:var(--color-ink)]');
    expect(toTailwindClass('color', '#0a0a0a')).toBe('text-[#0a0a0a]');
  });

  it('writes size limits as arbitrary values and flex-basis on the spacing scale', () => {
    expect(toTailwindClass('min-height', '256px')).toBe('min-h-[256px]');
    expect(toTailwindClass('max-width', '600px')).toBe('max-w-[600px]');
    expect(toTailwindClass('flex-basis', '16px')).toBe('basis-4');
    expect(toTailwindClass('flex-basis', 'calc(25% - 18px)')).toBe('basis-[calc(25%_-_18px)]');
    expect(toTailwindClass('flex-grow', '0')).toBe('grow-[0]');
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

  it('maps object-position to a keyword on the edges and an arbitrary pair elsewhere', () => {
    expect(toTailwindClass('object-position', '50% 50%')).toBe('object-center');
    expect(toTailwindClass('object-position', '0% 100%')).toBe('object-left-bottom');
    expect(toTailwindClass('object-position', '32% 70%')).toBe('object-[32%_70%]');
  });

  it('hints an arbitrary background-position so bg- is not read as a colour or size', () => {
    expect(toTailwindClass('background-position', '100% 0%')).toBe('bg-right-top');
    expect(toTailwindClass('background-position', '32% 70%')).toBe('bg-[position:32%_70%]');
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

  it('replaces the breakpoint utility when the edit names its @media', () => {
    const at = (media: string) =>
      patchTailwindLine(
        '<div className="p-2 md:p-6 lg:p-8">',
        { property: 'padding', oldValue: '24px', newValue: '16px' },
        { ...normal, media }
      );
    expect(at('(min-width: 768px)')).toEqual({
      line: '<div className="p-2 lg:p-8 md:p-4">',
      changed: true,
    });
    expect(at('(width >= 64rem)').line).toBe('<div className="p-2 md:p-6 lg:p-4">');
    expect(at('(min-width: 640px)').line).toBe('<div className="p-2 md:p-6 lg:p-8 sm:p-4">');
    const unknown = at('(orientation: portrait)');
    expect(unknown.changed).toBe(false);
    expect(unknown.warning).toMatch(/STYLING_AMBIGUOUS.*orientation/);
  });

  it('swaps a grid span class, leaves other breakpoints alone and keeps the start line unless the new value names one', () => {
    const span = (property: string, newValue: string, media?: string) =>
      patchTailwindLine(
        '<li className="col-start-1 col-span-2 md:col-span-4 row-span-1">',
        { property, oldValue: 'span 2', newValue },
        { ...normal, media }
      ).line;
    expect(span('grid-column', 'span 3')).toBe(
      '<li className="col-start-1 md:col-span-4 row-span-1 col-span-3">'
    );
    expect(span('grid-row', 'span 2')).toBe(
      '<li className="col-start-1 col-span-2 md:col-span-4 row-span-2">'
    );
    expect(span('grid-column', 'span 6', '(min-width: 768px)')).toBe(
      '<li className="col-start-1 col-span-2 row-span-1 md:col-span-6">'
    );
    expect(span('grid-column', '2 / span 3')).toBe(
      '<li className="md:col-span-4 row-span-1 col-[2_/_span_3]">'
    );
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
  it('editing a colour keeps the non-colour utilities that share its prefix', () => {
    const edit = (line: string, property: string) =>
      patchTailwindLine(line, { property, oldValue: 'red', newValue: '#0000ff' }, hover).line;

    expect(
      edit(
        '<div className="hover:bg-center hover:bg-cover hover:bg-no-repeat hover:bg-red-500 hover:bg-primary" />',
        'background-color'
      )
    ).toContain('className="hover:bg-center hover:bg-cover hover:bg-no-repeat hover:bg-[#0000ff]"');
    expect(
      edit('<p className="hover:text-center hover:text-white" />', 'color')
    ).toContain('className="hover:text-center hover:text-[#0000ff]"');
    expect(
      edit('<p className="hover:border-dashed hover:border-t-2 hover:border-black" />', 'border-color')
    ).toContain('className="hover:border-dashed hover:border-t-2 hover:border-[#0000ff]"');
  });

  it('editing background-position replaces the old position and keeps colour, size and image', () => {
    const { line: out } = patchTailwindLine(
      '<div className="hover:bg-center hover:bg-[position:1%_2%] hover:bg-cover hover:bg-red-500 hover:bg-[url(/a.png)]" />',
      { property: 'background-position', oldValue: '50% 50%', newValue: '32% 70%' },
      hover
    );
    expect(out).toContain(
      'className="hover:bg-cover hover:bg-red-500 hover:bg-[url(/a.png)] hover:bg-[position:32%_70%]"'
    );
  });

  it('editing object-position replaces the old position and keeps object-cover', () => {
    const { line: out } = patchTailwindLine(
      '<img className="hover:object-top hover:object-cover" />',
      { property: 'object-position', oldValue: '50% 0%', newValue: '32% 70%' },
      hover
    );
    expect(out).toContain('className="hover:object-cover hover:object-[32%_70%]"');
  });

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

describe('replaceTailwindUtility', () => {
  it('rewrites the variant utility a state rule came from', () => {
    const { line } = replaceTailwindUtility(
      '<span className="tip opacity-0 duration-200 group-hover:opacity-100">',
      {
        property: 'opacity',
        oldValue: '1',
        newValue: '0.8',
        ruleSelector: ':is(:where(.group):hover .group-hover\\:opacity-100)',
      }
    );
    expect(line).toBe('<span className="tip opacity-0 duration-200 group-hover:opacity-80">');
  });

  it('adds an arbitrary property under the same variant when Tailwind has no utility for it', () => {
    const { line } = replaceTailwindUtility(
      '<span className="opacity-0 group-hover:opacity-100">',
      {
        property: 'animation-delay',
        oldValue: '0s',
        newValue: '150ms',
        ruleSelector: ':is(:where(.group):hover .group-hover\\:opacity-100)',
      }
    );
    expect(line).toBe(
      '<span className="opacity-0 group-hover:opacity-100 group-hover:[animation-delay:150ms]">'
    );
  });

  it('rewrites a timing utility in place and collapses a list of equal values', () => {
    const { line } = replaceTailwindUtility(
      '<button className="px-4 transition-colors duration-150 hover:bg-zinc-700">',
      { property: 'transition-duration', oldValue: '0.15s, 0.15s', newValue: '400ms, 400ms' }
    );
    expect(line).toBe(
      '<button className="px-4 transition-colors duration-[400ms] hover:bg-zinc-700">'
    );
  });

  it('adds timing utilities on the Tailwind scale when the line has none', () => {
    const delay = replaceTailwindUtility('<a className="underline">', {
      property: 'transition-delay',
      oldValue: '0s',
      newValue: '0.3s',
    });
    const ease = replaceTailwindUtility(delay.line, {
      property: 'transition-timing-function',
      oldValue: 'ease',
      newValue: 'cubic-bezier(0.2, 0, 0, 1)',
    });
    expect(ease.line).toBe(
      '<a className="underline delay-300 ease-[cubic-bezier(0.2,_0,_0,_1)]">'
    );
  });
});
