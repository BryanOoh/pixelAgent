import { describe, expect, it } from 'vitest';
import { PEEK, SLOT, thumbFrame } from './versionThumb';

const holds = (frame: ReturnType<typeof thumbFrame>, rect: ReturnType<typeof thumbFrame>) =>
  frame.left <= rect.left &&
  frame.top <= rect.top &&
  frame.left + frame.width >= rect.left + rect.width &&
  frame.top + frame.height >= rect.top + rect.height;

describe('thumbFrame', () => {
  it('shows the top of an element far taller than the picture, large enough to read', () => {
    const page = { left: 40, top: 120, width: 1200, height: 11000 };
    const frame = thumbFrame(page, PEEK, false, page);

    expect(PEEK.width / frame.width).toBeGreaterThanOrEqual(0.25);
    expect(frame.width / frame.height).toBeCloseTo(PEEK.width / PEEK.height);
    expect(page.left - frame.left).toBeGreaterThanOrEqual(0);
    expect(page.left - frame.left).toBeLessThan(frame.width * 0.1);
    expect(page.top - frame.top).toBeGreaterThanOrEqual(0);
    expect(page.top - frame.top).toBeLessThan(frame.height * 0.1);
  });

  it('shows a small element whole and large in the preview', () => {
    const button = { left: 500, top: 600, width: 150, height: 44 };
    const frame = thumbFrame(button, PEEK, false);

    expect(holds(frame, button)).toBe(true);
    expect(button.width / frame.width).toBeGreaterThan(0.7);
    expect(frame.left + frame.width / 2).toBeCloseTo(button.left + button.width / 2);
  });

  it('fills the slot with the element instead of fitting it in', () => {
    const button = { left: 500, top: 600, width: 150, height: 44 };
    const frame = thumbFrame(button, SLOT, true, button);

    expect(button.height / frame.height).toBeGreaterThan(0.8);
    expect(frame.top + frame.height / 2).toBeCloseTo(button.top + button.height / 2);
    expect(button.left - frame.left).toBeGreaterThan(0);
  });

  it('starts a large element where it is told its content is', () => {
    const page = { left: 0, top: 0, width: 1200, height: 11000 };
    const frame = thumbFrame(page, SLOT, true, { left: 520, top: 240 });

    expect(frame.left).toBeGreaterThan(480);
    expect(frame.left).toBeLessThan(520);
    expect(frame.top).toBeGreaterThan(200);
    expect(frame.top).toBeLessThan(240);
  });

  it('crops a picture with no content of its own about its middle', () => {
    const canvas = { left: 100, top: 2000, width: 960, height: 400 };
    const frame = thumbFrame(canvas, SLOT, true);

    expect(frame.left + frame.width / 2).toBeCloseTo(canvas.left + canvas.width / 2);
    expect(canvas.height / frame.height).toBeGreaterThan(0.8);
  });
});
