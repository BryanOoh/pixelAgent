/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const domToCanvas = vi.fn();
vi.mock('modern-screenshot', () => ({ domToCanvas: (...args: unknown[]) => domToCanvas(...args) }));

import {
  captureBehind,
  expireCaptureCache,
  invalidateCaptureCache,
  snapshotCropOrigin,
} from './captureBehind';

// The WebGL refraction snapshot (modern-screenshot of document.body) is
// document-origin, while getBoundingClientRect() is viewport-relative. These
// tests pin the scroll correction so a scrolled edit panel never refracts
// stale content from the top of the document again.
describe('snapshotCropOrigin', () => {
  it('equals the viewport rect when the page is not scrolled', () => {
    expect(snapshotCropOrigin({ left: 100, top: 12 }, { x: 0, y: 0 }, 1)).toEqual({
      sx: 100,
      sy: 12,
    });
  });

  it('adds the scroll offset so the crop tracks document coordinates', () => {
    // Panel fixed at viewport top (12px) with the page scrolled 440px must
    // sample document y = 452, NOT the document top (the old bug).
    expect(snapshotCropOrigin({ left: 100, top: 12 }, { x: 0, y: 440 }, 1)).toEqual({
      sx: 100,
      sy: 452,
    });
  });

  it('multiplies by the device-pixel scale of the snapshot', () => {
    expect(snapshotCropOrigin({ left: 100, top: 12 }, { x: 8, y: 440 }, 2)).toEqual({
      sx: Math.round((100 + 8) * 2),
      sy: Math.round((12 + 440) * 2),
    });
  });

  it('rounds to whole device pixels for fractional rects', () => {
    expect(snapshotCropOrigin({ left: 100.4, top: 12.6 }, { x: 0, y: 50.5 }, 2)).toEqual({
      sx: Math.round(100.4 * 2),
      sy: Math.round((12.6 + 50.5) * 2),
    });
  });
});

// A full-page snapshot costs 100–500 ms of main thread. Bursts of invalidations
// (scroll events, attribute mutations) must not start one snapshot each.
describe('captureBehind under an invalidation storm', () => {
  beforeEach(() => {
    domToCanvas.mockReset();
    invalidateCaptureCache();
    HTMLCanvasElement.prototype.getContext = (() => null) as never;
  });

  it('runs at most one snapshot in flight plus one trailing snapshot', async () => {
    let release!: () => void;
    domToCanvas.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(document.createElement('canvas'));
        })
    );
    const surface = document.createElement('div');

    const calls: Promise<unknown>[] = [];
    for (let i = 0; i < 20; i++) {
      invalidateCaptureCache();
      calls.push(captureBehind({ surface, scale: 1 }));
    }
    await Promise.resolve();
    expect(domToCanvas).toHaveBeenCalledTimes(1);

    release();
    await vi.waitFor(() => expect(domToCanvas).toHaveBeenCalledTimes(2));
    release();
    await Promise.all(calls);
    expect(domToCanvas).toHaveBeenCalledTimes(2);
  });

  it('reuses the snapshot until something invalidates it', async () => {
    domToCanvas.mockResolvedValue(document.createElement('canvas'));
    const surface = document.createElement('div');
    await captureBehind({ surface, scale: 1 });
    await captureBehind({ surface, scale: 1 });
    expect(domToCanvas).toHaveBeenCalledTimes(1);
    invalidateCaptureCache();
    await captureBehind({ surface, scale: 1 });
    expect(domToCanvas).toHaveBeenCalledTimes(2);
  });

  it('keeps a snapshot for twenty times as long as it took', async () => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    domToCanvas.mockImplementation(async () => {
      now += 1000;
      return document.createElement('canvas');
    });
    const surface = document.createElement('div');
    // A host nothing has invalidated yet, as on a page that just loaded.
    const host = document.createElement('main');
    const render = async () => {
      expireCaptureCache(host);
      await captureBehind({ surface, host, scale: 1 });
    };
    await render();
    now += 19_000;
    await render();
    expect(domToCanvas).toHaveBeenCalledTimes(1);
    now += 2_000;
    await render();
    expect(domToCanvas).toHaveBeenCalledTimes(2);
    clock.mockRestore();
  });

  // The snapshot is cached per host and shared by every surface, so it must
  // leave all of them out. Excluding only the caller refracted the flyout's
  // own text back into it when the rail took the snapshot.
  it('keeps every glass surface out of the shared snapshot, not only the caller', async () => {
    domToCanvas.mockResolvedValue(document.createElement('canvas'));
    const caller = document.createElement('div');
    caller.className = 'pa-glass-surface';
    const other = document.createElement('div');
    other.className = 'pa-glass-surface pa-glass-panel';

    await captureBehind({ surface: caller, scale: 1 });

    const { filter } = domToCanvas.mock.calls[0][1] as { filter: (node: Node) => boolean };
    expect(filter(other)).toBe(false);
    expect(filter(document.createElement('p'))).toBe(true);
  });
});
