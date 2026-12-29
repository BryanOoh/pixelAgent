/**
 * Snapshot the host DOM region behind a glass surface so the WebGL2
 * displacement shader has pixels to refract.
 *
 * Uses `modern-screenshot` (a focused html2canvas alternative — ~14 KB gz)
 * which walks the target subtree, inlines computed styles into a cloned
 * SVG `<foreignObject>`, and rasterises via `Image` + `<canvas>`. The
 * cloned tree honors the page's actual CSS, fonts, and inline styles,
 * which is what makes the refracted background read as "the real page"
 * instead of a stylesheet-less skeleton.
 *
 * Every glass surface is excluded from the capture: the snapshot is cached per
 * host and shared, so a surface left in would be refracted into whichever
 * other surface re-crops it (and into itself on the next re-capture).
 *
 * For drag parity with Chromium's live `backdrop-filter: url(#…)` chain,
 * the full host snapshot is cached per host element. Drag frames re-crop
 * the cached canvas to the surface's current rect (~1 ms) instead of
 * running modern-screenshot again (~100–500 ms), so refraction tracks
 * the panel position at 60 fps. Callers invalidate the cache when the whole
 * page changes (window resize, theme toggle) and let it expire otherwise.
 */

import { domToCanvas } from 'modern-screenshot';

export interface CaptureBehindInputs {
  /** The glass surface element — the snapshot is cropped to its rect. */
  surface: HTMLElement;
  /** Root to capture from. Defaults to document.body. */
  host?: HTMLElement;
  /** Capture scale; <1 trades fidelity for speed. Defaults to devicePixelRatio. */
  scale?: number;
}

export interface CaptureResult {
  /** Cropped canvas matching the surface's visual rect, ready to feed the shader. */
  canvas: HTMLCanvasElement;
  /** Width and height of the cropped canvas in CSS pixels. */
  width: number;
  height: number;
}

interface CachedSnapshot {
  full: HTMLCanvasElement;
  scale: number;
  /** `performance.now()` after which {@link expireCaptureCache} drops it. */
  staleAt: number;
}

/**
 * How many times its own cost a snapshot is kept for. A long page takes over
 * a second to snapshot, so a fixed age could block it over and over; this keeps
 * the snapshots to about a twentieth of the time whatever the page.
 */
const LIFETIME_PER_COST = 20;

/**
 * Map a surface's viewport rect to the source crop origin (in device pixels)
 * within the document-origin snapshot. The snapshot from
 * `domToCanvas(document.body)` starts at the document top-left, but
 * `getBoundingClientRect()` is viewport-relative, so the page scroll offset
 * must be added back. Pure + exported so the scroll correction is covered by a
 * regression test without a canvas-capable DOM.
 */
export function snapshotCropOrigin(
  rect: { left: number; top: number },
  scroll: { x: number; y: number },
  scale: number
): { sx: number; sy: number } {
  return {
    sx: Math.round((rect.left + scroll.x) * scale),
    sy: Math.round((rect.top + scroll.y) * scale),
  };
}

const fullSnapshotByHost = new WeakMap<HTMLElement, CachedSnapshot>();
// In-flight snapshot per host. Invalidation does NOT drop it: a burst of
// invalidations (scroll events, attribute mutations) waits on the running
// snapshot and then starts ONE trailing snapshot, instead of starting a
// 100–500 ms full-page capture each and stacking them on the main thread.
const pendingByHost = new WeakMap<HTMLElement, Promise<HTMLCanvasElement | null>>();
// Bumped on invalidate; a snapshot started before the bump is returned to its
// caller but not cached, so the next call re-captures.
const generationByHost = new WeakMap<HTMLElement, number>();

/**
 * Drop the cached host snapshot. Call when the whole page has changed visually
 * (window resize, theme switch) so the next captureBehind runs a fresh
 * modern-screenshot pass instead of re-cropping stale pixels.
 */
export function invalidateCaptureCache(host: HTMLElement = document.body): void {
  fullSnapshotByHost.delete(host);
  generationByHost.set(host, (generationByHost.get(host) ?? 0) + 1);
}

/**
 * Drop the cached host snapshot if it is old for what it cost to take. Call
 * before a render that nothing on the page asked for (the panel resized, the
 * page scrolled), so small changes to the page are picked up in time.
 */
export function expireCaptureCache(host: HTMLElement = document.body): void {
  const cached = fullSnapshotByHost.get(host);
  if (cached && performance.now() > cached.staleAt) fullSnapshotByHost.delete(host);
}

async function captureFullHost(
  host: HTMLElement,
  scale: number
): Promise<HTMLCanvasElement | null> {
  for (;;) {
    const cached = fullSnapshotByHost.get(host);
    if (cached && cached.scale === scale) return cached.full;
    const inflight = pendingByHost.get(host);
    if (!inflight) break;
    // Re-check after it settles: reuse it if nothing invalidated it meanwhile,
    // otherwise the first waiter through starts the one trailing snapshot.
    if ((await inflight) === null) return null;
  }

  const generation = generationByHost.get(host) ?? 0;
  const startedAt = performance.now();
  const run = (async () => {
    try {
      const canvas = await domToCanvas(host, {
        scale,
        backgroundColor: null,
        // In Safari and Firefox the library redraws the finished page once per
        // image and background on it, 100 ms apart, to catch images that were
        // not decoded in time. A page with a hundred of them never got its
        // glass and stayed slow all along; one draw already has the images.
        features: { fixSvgXmlDecode: false },
        filter: (node) =>
          !(node instanceof Element && node.classList.contains('pa-glass-surface')),
      });
      if ((generationByHost.get(host) ?? 0) === generation) {
        const now = performance.now();
        const staleAt = now + (now - startedAt) * LIFETIME_PER_COST;
        fullSnapshotByHost.set(host, { full: canvas, scale, staleAt });
      }
      return canvas;
    } catch {
      return null;
    } finally {
      pendingByHost.delete(host);
    }
  })();
  pendingByHost.set(host, run);
  return run;
}

/**
 * Capture the page region behind the given glass surface and return a canvas
 * cropped to the surface's bounding rect (in CSS pixels). The full host
 * snapshot is cached — subsequent calls re-crop the cache, so calling this
 * once per drag frame is cheap (cropping is ~1 ms). See
 * {@link invalidateCaptureCache} and {@link expireCaptureCache} for when it is
 * taken again.
 *
 * Returns `null` if the capture fails (cross-origin canvas taint, missing
 * stylesheet, etc.); the caller should fall back to a blur-only look.
 */
export async function captureBehind(
  inputs: CaptureBehindInputs
): Promise<CaptureResult | null> {
  const { surface, host = document.body, scale = window.devicePixelRatio || 1 } = inputs;

  const full = await captureFullHost(host, scale);
  if (!full) return null;

  const rect = surface.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));

  // The full snapshot is captured from document.body, so its (0,0) is the
  // document origin — NOT the viewport. getBoundingClientRect() is
  // viewport-relative, so we must add the scroll offset to crop the region
  // actually behind the (position:fixed) surface. Without this, a scrolled
  // page refracts stale content from the top of the document (e.g. the nav
  // bar) instead of whatever sits under the panel, which reads as the
  // refraction "breaking" the moment the user scrolls to the element they're
  // editing.
  const { sx, sy } = snapshotCropOrigin(
    rect,
    { x: window.scrollX || 0, y: window.scrollY || 0 },
    scale
  );

  // Crop to the surface's CURRENT visual region — when called repeatedly
  // during a drag this samples a different region of the same cached full
  // canvas each frame, giving Chromium-parity live refraction without
  // re-running the expensive modern-screenshot pass.
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(
    full,
    sx,
    sy,
    Math.round(width * scale),
    Math.round(height * scale),
    0,
    0,
    width,
    height
  );

  return { canvas: out, width, height };
}
