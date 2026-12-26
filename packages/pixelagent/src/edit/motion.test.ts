import { expect, it } from 'vitest';
import { formatTime, parseTime, readMotionRows, splitList, withRowValue } from './motion';

it('reads times in s or ms and writes them back in ms', () => {
  expect(parseTime('0.15s')).toBe(150);
  expect(parseTime('200ms')).toBe(200);
  expect(parseTime('-0.5s')).toBe(-500);
  expect(parseTime('fast')).toBeNull();
  expect(formatTime(150)).toBe('150ms');
});

it('splits a list on top-level commas only', () => {
  expect(splitList('ease, cubic-bezier(0.4, 0, 0.2, 1), steps(4, end)')).toEqual([
    'ease',
    'cubic-bezier(0.4, 0, 0.2, 1)',
    'steps(4, end)',
  ]);
});

const computed = {
  'transition-property': 'opacity, transform',
  'transition-duration': '0.2s, 0.3s',
  'transition-delay': '0s',
  'transition-timing-function': 'ease, cubic-bezier(0.4, 0, 0.2, 1)',
  'animation-name': 'pulse',
  'animation-duration': '1.6s',
  'animation-delay': '0s',
  'animation-timing-function': 'ease-in-out',
};

it('lists one row per transition property and per animation, repeating short lists', () => {
  expect(readMotionRows(computed)).toEqual([
    { kind: 'transition', index: 0, name: 'opacity', duration: '200ms', delay: '0ms', easing: 'ease' },
    {
      kind: 'transition',
      index: 1,
      name: 'transform',
      duration: '300ms',
      delay: '0ms',
      easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
    },
    { kind: 'animation', index: 0, name: 'pulse', duration: '1600ms', delay: '0ms', easing: 'ease-in-out' },
  ]);
});

it('lists nothing for the default transition and no animation', () => {
  expect(
    readMotionRows({
      'transition-property': 'all',
      'transition-duration': '0s',
      'transition-delay': '0s',
      'transition-timing-function': 'ease',
      'animation-name': 'none',
      'animation-duration': '0s',
    })
  ).toEqual([]);
});

it('rewrites one entry of a list and keeps the others', () => {
  expect(withRowValue(computed, 'transition', 1, 'duration', '450ms')).toBe('200ms, 450ms');
  expect(withRowValue(computed, 'transition', 1, 'delay', '80ms')).toBe('0ms, 80ms');
  expect(withRowValue(computed, 'transition', 0, 'timing-function', 'linear')).toBe(
    'linear, cubic-bezier(0.4, 0, 0.2, 1)'
  );
});
