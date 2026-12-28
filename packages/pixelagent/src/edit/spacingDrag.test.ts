import { expect, it } from 'vitest';
import {
  axisDelta,
  formatSpacing,
  gapBands,
  marginBands,
  paddingBands,
  parseSpacingTokens,
  snapSpacing,
  stepSpacing,
} from './spacingDrag';

const TOKENS = [
  { name: '--space-sm', px: 8 },
  { name: '--space-lg', px: 16 },
  { name: '--space-xl', px: 24 },
];
const PLAIN = { free: false, shift: false };

it('grows a band when its handle is dragged away from the edge that stays put', () => {
  expect(axisDelta('padding', 'top', 5, 12)).toBe(12);
  expect(axisDelta('padding', 'bottom', 5, 12)).toBe(-12);
  expect(axisDelta('padding', 'left', 5, 12)).toBe(5);
  expect(axisDelta('padding', 'right', 5, 12)).toBe(-5);
  expect(axisDelta('margin', 'bottom', 5, 12)).toBe(12);
  expect(axisDelta('margin', 'right', 5, 12)).toBe(5);
  expect(axisDelta('gap', 'column', 5, 12)).toBe(5);
  expect(axisDelta('gap', 'row', 5, 12)).toBe(12);
});

it('steps by 1px without tokens, by 8px with Shift, and never goes below 0', () => {
  expect(snapSpacing(16 + 3.4, [], [], PLAIN)).toEqual({ px: 19, token: null });
  expect(snapSpacing(16 + 5, [], [], { free: false, shift: true })).toEqual({ px: 24, token: null });
  expect(snapSpacing(16 - 40, [], [], PLAIN)).toEqual({ px: 0, token: null });
  expect(snapSpacing(16 - 40, TOKENS, [], PLAIN)).toEqual({ px: 0, token: null });
});

it('snaps to the nearest token and names it, unless the tokens are bypassed', () => {
  expect(snapSpacing(21, TOKENS, [], PLAIN)).toEqual({ px: 24, token: TOKENS[2] });
  expect(snapSpacing(11, TOKENS, [], PLAIN)).toEqual({ px: 8, token: TOKENS[0] });
  expect(snapSpacing(21, TOKENS, [], { free: true, shift: false })).toEqual({ px: 21, token: null });
  expect(snapSpacing(16.2, TOKENS, [], { free: true, shift: false })).toEqual({ px: 16, token: TOKENS[1] });
});

it('steps by px past the largest token, so a big value does not jump down to it', () => {
  expect(snapSpacing(120 + 3, TOKENS, [], PLAIN)).toEqual({ px: 123, token: null });
});

it('pulls to a neighbour\'s value when the pointer is close to it', () => {
  const card = { name: '= .card', px: 20 };
  expect(snapSpacing(18.2, [], [card], PLAIN)).toEqual({ px: 20, token: card });
  expect(snapSpacing(15, [], [card], PLAIN)).toEqual({ px: 15, token: null });
  expect(snapSpacing(19, TOKENS, [card], PLAIN)).toEqual({ px: 20, token: card });
  expect(snapSpacing(16.5, TOKENS, [card], PLAIN)).toEqual({ px: 16, token: TOKENS[1] });
  expect(snapSpacing(19, [], [card], { free: true, shift: false })).toEqual({ px: 19, token: null });
});

it('steps a focused band with the arrow keys: token to token, or by px', () => {
  expect(stepSpacing(16, 1, TOKENS, PLAIN)).toBe(24);
  expect(stepSpacing(16, -1, TOKENS, PLAIN)).toBe(8);
  expect(stepSpacing(8, -1, TOKENS, PLAIN)).toBe(0);
  expect(stepSpacing(24, 1, TOKENS, PLAIN)).toBe(25);
  expect(stepSpacing(16, 1, TOKENS, { free: true, shift: false })).toBe(17);
  expect(stepSpacing(16, 1, [], { free: false, shift: true })).toBe(24);
  expect(stepSpacing(0, -1, [], PLAIN)).toBe(0);
});

it('writes a token as var() in CSS and as px for Tailwind, whose patcher maps px to a class', () => {
  expect(formatSpacing(24, TOKENS[2], 'global-css')).toBe('var(--space-xl)');
  expect(formatSpacing(24, TOKENS[2], 'tailwind')).toBe('24px');
  expect(formatSpacing(20, { name: '= .card', px: 20 }, 'global-css')).toBe('20px');
  expect(formatSpacing(13, null, 'css-modules')).toBe('13px');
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
    { property: 'padding', side: 'top', left: 102, top: 102, width: 196, height: 10, px: 10 },
    { property: 'padding', side: 'bottom', left: 102, top: 168, width: 196, height: 30, px: 30 },
    { property: 'padding', side: 'left', left: 102, top: 112, width: 40, height: 56, px: 40 },
    { property: 'padding', side: 'right', left: 278, top: 112, width: 20, height: 56, px: 20 },
  ]);
  expect(marginBands(rect, { top: 8, right: 0, bottom: 16, left: -4 })).toEqual([
    { property: 'margin', side: 'top', left: 100, top: 92, width: 200, height: 8, px: 8 },
    { property: 'margin', side: 'bottom', left: 100, top: 200, width: 200, height: 16, px: 16 },
    { property: 'margin', side: 'left', left: 100, top: 100, width: 0, height: 100, px: -4 },
    { property: 'margin', side: 'right', left: 300, top: 100, width: 0, height: 100, px: 0 },
  ]);

  const child = (left: number, top: number) => ({ left, top, right: left + 40, bottom: top + 20 });
  expect(
    gapBands({ left: 0, width: 100 }, [child(0, 0), child(52, 0), child(0, 28)], 8, 12)
  ).toEqual([
    { property: 'gap', side: 'column', left: 40, top: 0, width: 12, height: 20, px: 12 },
    { property: 'gap', side: 'row', left: 0, top: 20, width: 100, height: 8, px: 8 },
  ]);
});
