import { expect, it } from 'vitest';
import { focusAfterDrag, parseFocus } from './imageFocus';

const WIDE = { width: 400, height: 200 };
const TALL = { width: 200, height: 400 };
const SQUARE_BOX = { width: 200, height: 200 };
const CENTER = { x: 50, y: 50 };

it('moves the picture with the pointer on the cropped axis', () => {
  expect(focusAfterDrag(50, 0, WIDE, SQUARE_BOX, CENTER)).toEqual({ x: 25, y: 50 });
  expect(focusAfterDrag(0, -20, TALL, SQUARE_BOX, CENTER)).toEqual({ x: 50, y: 60 });
});

it('ignores the axis where nothing is cropped', () => {
  expect(focusAfterDrag(50, 80, WIDE, SQUARE_BOX, CENTER)).toEqual({ x: 25, y: 50 });
  expect(focusAfterDrag(50, 80, { width: 300, height: 300 }, SQUARE_BOX, { x: 10, y: 90 })).toEqual({
    x: 10,
    y: 90,
  });
});

it('clamps to 0–100%', () => {
  expect(focusAfterDrag(500, 0, WIDE, SQUARE_BOX, CENTER).x).toBe(0);
  expect(focusAfterDrag(-500, 0, WIDE, SQUARE_BOX, CENTER).x).toBe(100);
});

it('scales the drag by how far the picture overflows its box', () => {
  expect(focusAfterDrag(30, 0, { width: 1600, height: 400 }, { width: 100, height: 200 }, CENTER)).toEqual({
    x: 46,
    y: 50,
  });
});

it('reads a percentage pair and falls back to the centre', () => {
  expect(parseFocus('32% 70%')).toEqual({ x: 32, y: 70 });
  expect(parseFocus('10px 20px')).toEqual({ x: 50, y: 50 });
});
