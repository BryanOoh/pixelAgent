/** @vitest-environment jsdom */
import { expect, it } from 'vitest';
import {
  easingPoints,
  findNearbyMotion,
  formatEasing,
  linearStops,
  springBounce,
  springEasing,
  formatDuration,
  formatTime,
  parseTime,
  readMotionRows,
  scaleTimes,
  splitList,
  withRowValue,
} from './motion';

it('reads times in s or ms and writes them back in ms, or s from one second up', () => {
  expect(parseTime('0.15s')).toBe(150);
  expect(parseTime('200ms')).toBe(200);
  expect(parseTime('-0.5s')).toBe(-500);
  expect(parseTime('fast')).toBeNull();
  expect(formatTime(150)).toBe('150ms');
  expect(formatTime(14000)).toBe('14s');
  expect(formatTime(1467)).toBe('1.467s');
  expect(formatTime(-1500)).toBe('-1.5s');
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
    { kind: 'animation', index: 0, name: 'pulse', duration: '1.6s', delay: '0ms', easing: 'ease-in-out' },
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

it('gives the bezier control points of an easing, or null when it is not a single curve', () => {
  expect(easingPoints('ease-out')).toEqual([0, 0, 0.58, 1]);
  expect(easingPoints('cubic-bezier(0.34, 1.56, 0.64, 1)')).toEqual([0.34, 1.56, 0.64, 1]);
  expect(easingPoints('steps(4, end)')).toBeNull();
});

it('writes dragged control points back as a cubic-bezier with x held inside 0..1', () => {
  expect(formatEasing([0.337, 1.561, 1.2, -0.004])).toBe('cubic-bezier(0.34, 1.56, 1, 0)');
});

it('finds motion on an ancestor, a descendant and a sibling of an element that has none', () => {
  document.head.innerHTML =
    '<style>.card,.tip,.body{transition-property:opacity;transition-duration:0.2s}.item{animation-name:rise;animation-duration:1s}</style>';
  document.body.innerHTML = `
    <section><article class="card"><h3 id="title">Title</h3></article></section>
    <section><button id="anchor">Hover <span class="tip">Tip</span></button></section>
    <section><button id="trigger">Open</button><p class="body">Text</p></section>
    <section><ol id="list"><li class="item">a</li><li class="item">b</li></ol></section>`;
  const near = (id: string) =>
    findNearbyMotion(document.getElementById(id)!).map((found) => found.label);

  expect(near('title')).toEqual(['article.card']);
  expect(near('anchor')).toEqual(['span.tip']);
  expect(near('trigger')).toEqual(['p.body']);
  expect(near('list')).toEqual(['li.item']);
});

it('scales every time in a list by a speed factor', () => {
  expect(scaleTimes('0.3s, 150ms', 2)).toBe('150ms, 75ms');
  expect(scaleTimes('0.3s, 0s', 0.5)).toBe('600ms, 0ms');
});

it('writes a length of time the short way for reading', () => {
  expect(formatDuration(600)).toBe('600ms');
  expect(formatDuration(1500)).toBe('1.5s');
  expect(formatDuration(18000)).toBe('18s');
  expect(formatDuration(333.33)).toBe('333ms');
  expect(formatDuration(4445)).toBe('4.4s');
});

it('turns a spring into linear() stops that overshoot only when it bounces, and reads the bounce back', () => {
  const flat = springEasing(0);
  expect(flat.startsWith('linear(0, ')).toBe(true);
  expect(flat.endsWith(', 1)')).toBe(true);
  expect(Math.max(...linearStops(flat)!)).toBe(1);
  expect(flat.length).toBeLessThanOrEqual(125);

  const bouncy = linearStops(springEasing(0.5))!;
  expect(Math.max(...bouncy)).toBeGreaterThan(1.1);
  expect(Math.min(...bouncy.slice(bouncy.indexOf(Math.max(...bouncy))))).toBeLessThan(1);

  expect(springBounce(springEasing(0.35))).toBe(0.35);
  expect(springBounce('linear(0 0%, 0.5 50%, 1 100%)')).toBeNull();
  expect(springBounce(springEasing(0.2).replace(/, /g, ' 5%, '))).toBe(0.2);
  expect(linearStops('ease-out')).toBeNull();
});
