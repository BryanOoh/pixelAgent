import { expect, it } from 'vitest';
import { axisDelta, gapBands, paddingBands, parseSpacingTokens, snapSpacing } from './spacingDrag';

const TOKENS = [
  { name: '--space-sm', px: 8 },
  { name: '--space-lg', px: 16 },
  { name: '--space-xl', px: 24 },
];
const PLAIN = { free: false, shift: false };

it('grows a band when its handle is dragged away from the edge it sits on', () => {
  expect(axisDelta('top', 5, 12)).toBe(12);
  expect(axisDelta('bottom', 5, 12)).toBe(-12);
  expect(axisDelta('left', 5, 12)).toBe(5);
  expect(axisDelta('right', 5, 12)).toBe(-5);
  expect(axisDelta('column', 5, 12)).toBe(5);
  expect(axisDelta('row', 5, 12)).toBe(12);
});

it('steps by 1px without tokens, by 8px with Shift, and never goes below 0', () => {
  expect(snapSpacing(16 + 3.4, [], PLAIN)).toEqual({ px: 19, token: null });
  expect(snapSpacing(16 + 5, [], { free: false, shift: true })).toEqual({ px: 24, token: null });
  expect(snapSpacing(16 - 40, [], PLAIN)).toEqual({ px: 0, token: null });
  expect(snapSpacing(16 - 40, TOKENS, PLAIN)).toEqual({ px: 0, token: null });
});

it('snaps to the nearest token and names it, unless the tokens are bypassed', () => {
  expect(snapSpacing(21, TOKENS, PLAIN)).toEqual({ px: 24, token: TOKENS[2] });
  expect(snapSpacing(11, TOKENS, PLAIN)).toEqual({ px: 8, token: TOKENS[0] });
  expect(snapSpacing(21, TOKENS, { free: true, shift: false })).toEqual({ px: 21, token: null });
  expect(snapSpacing(16.2, TOKENS, { free: true, shift: false })).toEqual({ px: 16, token: TOKENS[1] });
});

it('steps by px past the largest token, so a big value does not jump down to it', () => {
  expect(snapSpacing(120 + 3, TOKENS, PLAIN)).toEqual({ px: 123, token: null });
});

it('reads --space-* and --spacing-* lengths as tokens', () => {
  expect(
    parseSpacingTokens({
      '--space-sm': '8px',
      '--spacing-4': '1rem',
      '--space-fluid': 'clamp(8px, 2vw, 24px)',
      '--radius-sm': '8px',
    })
  ).toEqual([
    { name: '--space-sm', px: 8 },
    { name: '--spacing-4', px: 16 },
  ]);
});

it('lays padding bands inside the border and gap bands between children', () => {
  const rect = { left: 100, top: 100, width: 200, height: 100 };
  const sides = (n: number) => ({ top: n, right: n, bottom: n, left: n });
  expect(paddingBands(rect, sides(2), { top: 10, right: 20, bottom: 30, left: 40 })).toEqual([
    { side: 'top', left: 102, top: 102, width: 196, height: 10, px: 10 },
    { side: 'bottom', left: 102, top: 168, width: 196, height: 30, px: 30 },
    { side: 'left', left: 102, top: 112, width: 40, height: 56, px: 40 },
    { side: 'right', left: 278, top: 112, width: 20, height: 56, px: 20 },
  ]);

  const child = (left: number, top: number) => ({ left, top, right: left + 40, bottom: top + 20 });
  expect(
    gapBands({ left: 0, width: 100 }, [child(0, 0), child(52, 0), child(0, 28)], 8, 12)
  ).toEqual([
    { side: 'column', left: 40, top: 0, width: 12, height: 20, px: 12 },
    { side: 'row', left: 0, top: 20, width: 100, height: 8, px: 8 },
  ]);
});
