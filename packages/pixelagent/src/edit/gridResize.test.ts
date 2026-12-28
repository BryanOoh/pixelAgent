import { expect, it } from 'vitest';
import { spanForSize, trackAt, tracksWithin } from './gridResize';

const FOUR = [100, 100, 100, 100];

it('snaps a dragged size to the nearest whole number of tracks, gaps included', () => {
  expect(spanForSize(FOUR, 10, 0, 100, 4)).toBe(1);
  expect(spanForSize(FOUR, 10, 0, 154, 4)).toBe(1);
  expect(spanForSize(FOUR, 10, 0, 156, 4)).toBe(2);
  expect(spanForSize(FOUR, 10, 0, 320, 4)).toBe(3);
});

it('measures from the track the item starts on when tracks differ in size', () => {
  expect(spanForSize([50, 200, 50], 0, 1, 180, 2)).toBe(1);
  expect(spanForSize([50, 200, 50], 0, 1, 240, 2)).toBe(2);
});

it('never goes below one track or past the tracks left after the start', () => {
  expect(spanForSize(FOUR, 10, 0, -300, 4)).toBe(1);
  expect(spanForSize(FOUR, 10, 0, 5000, 4)).toBe(4);
  expect(spanForSize(FOUR, 10, 2, 5000, 2)).toBe(2);
});

it('repeats the last track for rows the grid has not made yet', () => {
  expect(spanForSize([80], 20, 0, 290, Infinity)).toBe(3);
  expect(spanForSize([0], 0, 0, 290, Infinity)).toBe(1);
});

it('counts the tracks other items reach into, for the row limit', () => {
  expect(tracksWithin([100, 100, 100], 10, 100)).toBe(1);
  expect(tracksWithin([100, 100, 100], 10, 210)).toBe(2);
  expect(tracksWithin([100, 100, 100], 10, 111)).toBe(2);
  expect(tracksWithin([100, 100, 100], 10, 0)).toBe(0);
});

it('finds the track an offset from the grid edge falls on', () => {
  expect(trackAt([100, 100, 100], 10, 0)).toBe(0);
  expect(trackAt([100, 100, 100], 10, 110)).toBe(1);
  expect(trackAt([100, 100, 100], 10, 222)).toBe(2);
});
