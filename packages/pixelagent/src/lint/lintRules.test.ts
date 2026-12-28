import { describe, expect, it } from 'vitest';
import {
  describeTokens,
  lintSiblings,
  lintTokens,
  mergePending,
  nearColorToken,
  nearLengthToken,
  tokenNote,
  type LintToken,
  type LintTokens,
  type SiblingSample,
} from './lintRules';

const INK: LintToken = { name: 'Ink', varName: '--color-ink', value: '#19191b' };
const COAL: LintToken = { name: 'Coal', varName: '--color-coal', value: '#1c1c1e' };
const VEIL: LintToken = { name: 'Veil', varName: '--color-veil', value: 'rgba(25, 25, 27, 0.5)' };
const SM: LintToken = { name: 'Space sm', varName: '--space-sm', value: '8px' };
const MD: LintToken = { name: 'Space md', varName: '--space-md', value: '12px' };

describe('nearColorToken', () => {
  it('passes a colour equal to a token, even when another token is near', () => {
    expect(nearColorToken('rgb(25, 25, 27)', [COAL, INK])).toBeNull();
  });

  it('reports the nearest token when several are within tolerance', () => {
    expect(nearColorToken('rgb(26, 26, 28)', [COAL, INK])).toBe(INK);
    expect(nearColorToken('rgb(27, 27, 30)', [INK, COAL])).toBe(COAL);
  });

  it('is silent when any channel is further than 6 or the alpha differs', () => {
    expect(nearColorToken('rgb(25, 25, 34)', [INK])).toBeNull();
    expect(nearColorToken('rgba(26, 26, 28, 0.4)', [INK, VEIL])).toBeNull();
    expect(nearColorToken('rgba(26, 26, 28, 0.5)', [INK, VEIL])).toBe(VEIL);
  });
});

describe('nearLengthToken', () => {
  it('passes equal, reports within 2px with the nearest token, ignores far and zero', () => {
    expect(nearLengthToken('12px', [SM, MD])).toBeNull();
    expect(nearLengthToken('13px', [SM, MD])).toBe(MD);
    expect(nearLengthToken('9.5px', [MD, SM])).toBe(SM);
    expect(nearLengthToken('14px', [SM, MD])).toBe(MD);
    expect(nearLengthToken('15px', [SM, MD])).toBeNull();
    expect(nearLengthToken('0px', [{ ...SM, value: '2px' }])).toBeNull();
  });
});

describe('lintTokens', () => {
  const tokens: LintTokens = { color: [INK], text: [], space: [SM, MD], radius: [] };

  it('groups by property, value and token, counts each element once, largest group first', () => {
    const findings = lintTokens(
      [
        { element: 'a', label: 'padding', property: 'padding-top', kind: 'space', value: '13px' },
        { element: 'a', label: 'padding', property: 'padding-left', kind: 'space', value: '13px' },
        { element: 'b', label: 'padding', property: 'padding-top', kind: 'space', value: '13px' },
        { element: 'b', label: 'gap', property: 'row-gap', kind: 'space', value: '13px' },
        { element: 'e', label: 'gap', property: 'row-gap', kind: 'space', value: '13px' },
        { element: 'e', label: 'gap', property: 'column-gap', kind: 'space', value: '13px' },
        { element: 'c', label: 'color', property: 'color', kind: 'color', value: 'rgb(26, 26, 28)' },
        { element: 'c', label: 'padding', property: 'padding-top', kind: 'space', value: '12px' },
        { element: 'd', label: 'border-radius', property: 'border-top-left-radius', kind: 'radius', value: '7px' },
      ],
      tokens
    );
    expect(findings.map((f) => [f.label, f.value, f.token.varName, f.elements])).toEqual([
      ['padding', '13px', '--space-md', ['a', 'b']],
      ['gap', '13px', '--space-md', ['b', 'e']],
      ['color', '#1A1A1C', '--color-ink', ['c']],
    ]);
    expect(tokenNote(findings[2])).toBe(
      'color #1A1A1C is close to token Ink (--color-ink, #19191B). Use the token. 1 element.'
    );
    expect(tokenNote(findings[0])).toContain('2 elements.');
    expect(findings[0].changes.get('a')).toEqual([
      { property: 'padding-top', oldValue: '13px', newValue: 'var(--space-md)' },
      { property: 'padding-left', oldValue: '13px', newValue: 'var(--space-md)' },
    ]);
    expect(findings[1].changes.get('b')).toEqual([
      { property: 'row-gap', oldValue: '13px', newValue: 'var(--space-md)' },
    ]);
    expect(findings[1].changes.get('e')).toEqual([
      { property: 'gap', oldValue: '13px', newValue: 'var(--space-md)' },
    ]);
  });
});

describe('describeTokens', () => {
  it('counts each kind and says which kinds are not checked', () => {
    expect(describeTokens({ color: [INK, COAL], text: [SM], space: [SM, MD], radius: [SM] })).toBe(
      '2 colours, 1 text style, 2 spacing, 1 radius tokens found on this page.'
    );
    expect(describeTokens({ color: [INK], text: [], space: [], radius: [] })).toBe(
      '1 colour tokens found on this page. No text style, spacing or radius tokens, so those are not checked.'
    );
    expect(describeTokens({ color: [], text: [], space: [], radius: [] })).toMatch(/no design tokens/);
  });
});

describe('lintSiblings', () => {
  const card = (element: string, radius: string, classes = 'card'): SiblingSample<string> => ({
    element,
    tag: 'div',
    classes,
    values: [
      { property: 'border-radius', label: 'border-radius', value: radius },
      { property: 'padding-top', label: 'padding', value: '16px' },
    ],
  });

  it('reports the minority against a strict majority', () => {
    const findings = lintSiblings([[card('a', '8px'), card('b', '8px'), card('c', '4px')]]);
    expect(findings).toEqual([
      { label: 'border-radius', value: '4px', majority: '8px', elements: ['c'] },
    ]);
  });

  it('reports nothing on a tie', () => {
    expect(
      lintSiblings([[card('a', '8px'), card('b', '8px'), card('c', '4px'), card('d', '4px')]])
    ).toEqual([]);
  });

  it('reports nothing for fewer than three siblings', () => {
    expect(lintSiblings([[card('a', '8px'), card('b', '4px')]])).toEqual([]);
  });

  it('treats different class lists as different groups', () => {
    expect(
      lintSiblings([[card('a', '8px'), card('b', '8px'), card('c', '4px', 'card featured')]])
    ).toEqual([]);
  });
});

describe('mergePending', () => {
  it('adds fixes to the edits, and an edit to the same property replaces the fix', () => {
    const fix = (property: string) => ({ property, oldValue: '13px', newValue: 'var(--space-md)' });
    const edit = { property: 'gap', oldValue: '12px', newValue: '20px' };
    const merged = mergePending(
      new Map([
        ['a', [fix('gap'), fix('padding-top')]],
        ['b', [fix('gap')]],
      ]),
      new Map([['a', new Map([['normal', [edit]]])]])
    );
    expect(merged.get('a')?.get('normal')).toEqual([edit, fix('padding-top')]);
    expect(merged.get('b')?.get('normal')).toEqual([fix('gap')]);
  });
});
