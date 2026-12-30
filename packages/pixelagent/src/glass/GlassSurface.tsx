import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CSSProperties, ReactNode } from 'react';
import { generateLiquidGlassMap, type DisplacementMap } from './displacementMap';
import {
  frostBackdropStyle,
  supportsBackdropSvgRefraction,
  type GlassBackdropIntensity,
} from './backdropSupport';
import {
  DISPERSION,
  REFRACTION_GAIN_DEFAULT,
  REFRACTION_GAIN_ENHANCED,
} from './displacementMap';

export type GlassShape = 'capsule' | 'rect';
export type GlassTint = 'neutral' | 'accent';

interface GlassSurfaceProps {
  shape?: GlassShape;
  cornerRadius?: number;
  tint?: GlassTint;
  /** `enhanced` = stronger blur + rim refraction (toolbar). */
  intensity?: GlassBackdropIntensity;
  /** A soft white light on the glass that follows the pointer while it is over the surface. */
  light?: boolean;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

let filterCounter = 0;

/** How long the page and the surface stay still before a new snapshot is taken. */
const REST_MS = 300;

// Each channel is displaced on its own (red furthest, blue least), masked to
// that channel, then screen-blended back — disjoint channels make screen an add.
const DISPERSION_CHANNELS = [
  { channel: 'r', spread: DISPERSION, matrix: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0' },
  { channel: 'g', spread: 0, matrix: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0' },
  { channel: 'b', spread: -DISPERSION, matrix: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0' },
];

/**
 * True when a record's attribute value actually changed. Re-adding a class
 * that is already there still queues a record — sites do it on every
 * pointermove (e.g. a custom cursor's `classList.add`) — and treating that as
 * a theme change re-snapshotted the whole page per mouse move in the WebGL path.
 */
export function attributeChanged(records: MutationRecord[]): boolean {
  return records.some(
    (r) =>
      r.attributeName !== null &&
      r.oldValue !== (r.target as Element).getAttribute(r.attributeName)
  );
}

export function GlassSurface({
  shape = 'rect',
  cornerRadius,
  tint = 'neutral',
  intensity = 'default',
  light = false,
  className = '',
  style,
  children,
}: GlassSurfaceProps) {
  const radius = cornerRadius ?? (shape === 'capsule' ? 9999 : 12);
  const refractionGain =
    intensity === 'enhanced' ? REFRACTION_GAIN_ENHANCED : REFRACTION_GAIN_DEFAULT;
  const surfaceRef = useRef<HTMLDivElement>(null);
  const lightRef = useRef<HTMLDivElement>(null);
  // The pointer's place goes on the light layer, not on the surface, so a
  // pointer move restyles that one childless element and not the panel's content.
  useEffect(() => {
    const surface = surfaceRef.current;
    const layer = lightRef.current;
    if (!light || !surface || !layer) return;
    const follow = (event: PointerEvent) => {
      const box = surface.getBoundingClientRect();
      layer.style.setProperty('--pa-light-x', `${event.clientX - box.left}px`);
      layer.style.setProperty('--pa-light-y', `${event.clientY - box.top}px`);
    };
    surface.addEventListener('pointermove', follow, { passive: true });
    surface.addEventListener('pointerenter', follow, { passive: true });
    return () => {
      surface.removeEventListener('pointermove', follow);
      surface.removeEventListener('pointerenter', follow);
    };
  }, [light]);
  const webglCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDraggingRef = useRef(false);
  // Module ref keeps the resolved fallback APIs across re-renders so drag
  // frames don't pay the cost of awaiting a dynamic-import promise (the
  // module is cached, but `await` still posts a microtask each frame which
  // compounds visibly at 60 fps).
  const fallbackModsRef = useRef<{
    captureBehind: typeof import('./captureBehind').captureBehind;
    expireCaptureCache: typeof import('./captureBehind').expireCaptureCache;
    scrolledPastCapture: typeof import('./captureBehind').scrolledPastCapture;
    renderDisplaced: typeof import('./glassDisplacementWebGL').renderDisplaced;
  } | null>(null);
  const filterId = useMemo(() => `pa-lg-${++filterCounter}`, []);
  const [map, setMap] = useState<DisplacementMap | null>(null);

  // Decide the rendering path ON THE CLIENT only — `supportsBackdropSvgRefraction`
  // returns false during SSR (no navigator), which would mismatch hydration if
  // we keyed the JSX off of it directly. Starting at `null` makes both server
  // and first client render produce the same DOM; the effect flips it to the
  // real value on mount, triggering a re-render with the correct branch.
  const [usesWebglFallback, setUsesWebglFallback] = useState<boolean | null>(null);
  useEffect(() => {
    const needsFallback = !supportsBackdropSvgRefraction();
    setUsesWebglFallback(needsFallback);
    // Eager warm-up: kick off the lazy chunks the moment we know we'll need
    // them, instead of waiting for the displacement map + RAF tick + capture
    // to finish in series. The network fetch overlaps the synchronous setup,
    // shaving the visible "no refraction → refraction" delay by 50–200 ms.
    if (needsFallback) {
      void import('./captureBehind');
      void import('./glassDisplacementWebGL');
    }
  }, []);

  // Tick that invalidates the cached refraction render on scroll/resize.
  const [refractionTick, setRefractionTick] = useState(0);

  useLayoutEffect(() => {
    const el = surfaceRef.current;
    if (!el) return;

    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        if (w < 8 || h < 8) return;
        const effectiveRadius =
          shape === 'capsule' ? h / 2 : Math.min(radius, w / 2, h / 2);
        const result = generateLiquidGlassMap(w, h, effectiveRadius, refractionGain);
        if (result) setMap(result);
      });
    };

    update();
    const observer = new ResizeObserver(() => {
      update();
      // Sync-resize the WebGL canvas to the new surface dimensions in the
      // SAME frame as the layout change. Without this, CSS scales the
      // canvas (`width:100%; height:100%`) to the surface's new larger
      // size while the canvas intrinsic pixel buffer is still at the old
      // smaller dimensions — the browser stretches stale pixels and the
      // refraction reads as vertical "smear" bands until the async render
      // lands. Resizing here also clears the canvas to transparent, so
      // the brief gap shows the surface's backdrop blur (frosted glass)
      // rather than distorted stale content.
      const canvas = webglCanvasRef.current;
      if (canvas) {
        const r = el.getBoundingClientRect();
        const w = Math.max(1, Math.round(r.width));
        const h = Math.max(1, Math.round(r.height));
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
      }
      setRefractionTick((t) => t + 1);
    });
    observer.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [shape, radius, refractionGain]);

  // WebGL refraction path (Safari/Firefox). Dynamic-imports the heavy
  // dependencies — Chromium users never download these chunks because the
  // useState flag stays false on their first effect run.
  useEffect(() => {
    if (!usesWebglFallback || !map) return;
    const surface = surfaceRef.current;
    const canvas = webglCanvasRef.current;
    if (!surface || !canvas) return;

    let cancelled = false;
    (async () => {
      // First call: resolve the dynamic imports once and pin their exports
      // to a ref. Subsequent calls during a drag skip the await chain and
      // run synchronously up to the (async) captureBehind, removing a
      // microtask hop per frame that was visible as input lag.
      let mods = fallbackModsRef.current;
      if (!mods) {
        const [capturer, renderer] = await Promise.all([
          import('./captureBehind'),
          import('./glassDisplacementWebGL'),
        ]);
        if (cancelled) return;
        mods = {
          captureBehind: capturer.captureBehind,
          expireCaptureCache: capturer.expireCaptureCache,
          scrolledPastCapture: capturer.scrolledPastCapture,
          renderDisplaced: renderer.renderDisplaced,
        };
        fallbackModsRef.current = mods;
      }
      const { captureBehind, expireCaptureCache, scrolledPastCapture, renderDisplaced } = mods;
      const draw = async () => {
        const cap = await captureBehind({ surface });
        if (cancelled || !cap) return;
        await renderDisplaced({
          background: cap.canvas,
          displacementMap: map,
          width: cap.width,
          height: cap.height,
          canvas,
        });
        if (cancelled) return;
        // First successful frame — fade the canvas in over the backdrop blur
        // so the user never sees an empty/dark rectangle while the pipeline
        // catches up. CSS handles the transition.
        canvas.setAttribute('data-pa-ready', '1');
      };
      // A later tick cancels this run, so what follows a rest happens once
      // scrolling, resizing or dragging has stopped.
      const rest = () => new Promise((resolve) => setTimeout(resolve, REST_MS));

      // Past the end of the snapshot the plain backdrop blur shows until the
      // page rests and a new one is taken.
      if (scrolledPastCapture(surface)) {
        canvas.removeAttribute('data-pa-ready');
        await rest();
        if (cancelled) return;
      }
      // Renders are mostly the panel's own doing (a section opened, the page
      // scrolled), so they re-crop the snapshot the surfaces share. An old one
      // is replaced afterwards, never in the middle of a movement.
      await draw();
      await rest();
      if (cancelled || isDraggingRef.current) return;
      if (expireCaptureCache()) await draw();
    })().catch(() => {
      // Capture or shader failure → keep the blur-only look (still better than
      // a flash of empty canvas). Swallowed quietly to avoid noisy consoles on
      // pages with cross-origin assets the snapshot can't access.
    });

    return () => {
      cancelled = true;
    };
  }, [usesWebglFallback, map, refractionTick]);

  // Re-render the refraction whenever the page content underneath might have
  // shifted. Scroll just changes the crop region (the cached host snapshot
  // stays valid as far as it reaches), drag moves the surface (same), so both
  // trigger a tick, which re-crops the cached canvas in ~1 ms.
  // Window resize + theme switch invalidate the cache (page content actually
  // changed), wired below.
  useEffect(() => {
    if (!usesWebglFallback) return;
    const onScroll = () => setRefractionTick((t) => t + 1);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => window.removeEventListener('scroll', onScroll, true);
  }, [usesWebglFallback]);

  // Drag tracking — match Chromium's live `backdrop-filter` behavior by
  // re-cropping the cached snapshot at the surface's new position while it
  // moves under a pressed pointer. ~1 ms per frame keeps refraction stuck to
  // the page underneath instead of the panel. Keyed on the surface actually
  // moving, not on where the press started: a surface dragged by a handle that
  // lives in a sibling surface (the Edit flyout, moved by the rail's grip)
  // never sees the pointerdown itself.
  useEffect(() => {
    if (!usesWebglFallback) return;
    const surface = surfaceRef.current;
    if (!surface) return;

    let origin: { left: number; top: number } | null = null;
    let dragging = false;
    let raf = 0;
    const tick = () => {
      raf = 0;
      setRefractionTick((t) => t + 1);
    };
    const scheduleTick = () => {
      if (raf === 0) raf = requestAnimationFrame(tick);
    };

    const onDown = () => {
      const { left, top } = surface.getBoundingClientRect();
      origin = { left, top };
    };
    const onMove = () => {
      if (!origin) return;
      const { left, top } = surface.getBoundingClientRect();
      if (left === origin.left && top === origin.top) return;
      origin = { left, top };
      dragging = true;
      isDraggingRef.current = true;
      scheduleTick();
    };
    const onUp = () => {
      if (dragging) {
        dragging = false;
        isDraggingRef.current = false;
        // Final tick so the canvas lands on the exact drop position.
        scheduleTick();
      }
      origin = null;
    };

    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      if (raf !== 0) cancelAnimationFrame(raf);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [usesWebglFallback]);

  // Cache invalidation — window resize and theme change actually rearrange
  // the underlying page pixels, so the cached snapshot is no longer valid.
  // Tick triggers a fresh modern-screenshot pass on the next render.
  useEffect(() => {
    if (!usesWebglFallback) return;
    let cancelled = false;
    const invalidate = async () => {
      if (cancelled) return;
      const { invalidateCaptureCache } = await import('./captureBehind');
      if (!cancelled) {
        invalidateCaptureCache();
        setRefractionTick((t) => t + 1);
      }
    };
    const onResize = () => {
      void invalidate();
    };
    window.addEventListener('resize', onResize);
    const themeObserver = new MutationObserver((records) => {
      if (attributeChanged(records)) void invalidate();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
      themeObserver.disconnect();
    };
  }, [usesWebglFallback]);

  const filterPortal =
    map && usesWebglFallback === false && typeof document !== 'undefined'
      ? createPortal(
          <svg
            aria-hidden
            width="0"
            height="0"
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              width: 0,
              height: 0,
              overflow: 'hidden',
              pointerEvents: 'none',
            }}
          >
            <defs>
              <filter
                id={filterId}
                filterUnits="userSpaceOnUse"
                colorInterpolationFilters="sRGB"
                x="0"
                y="0"
                width={map.width}
                height={map.height}
              >
                <feImage
                  href={map.href}
                  xlinkHref={map.href}
                  width={map.width}
                  height={map.height}
                  preserveAspectRatio="none"
                  result="map"
                />
                {DISPERSION_CHANNELS.flatMap(({ channel, spread, matrix }) => [
                  <feDisplacementMap
                    key={`${channel}-displace`}
                    in="SourceGraphic"
                    in2="map"
                    scale={map.scale * (1 + spread)}
                    xChannelSelector="R"
                    yChannelSelector="G"
                  />,
                  <feColorMatrix key={channel} type="matrix" values={matrix} result={channel} />,
                ])}
                <feBlend in="r" in2="g" mode="screen" result="rg" />
                <feBlend in="rg" in2="b" mode="screen" />
              </filter>
            </defs>
          </svg>,
          document.body
        )
      : null;

  return (
    <>
      {filterPortal}
      <div
        ref={surfaceRef}
        className={`pa-glass-surface pa-glass-surface--${shape} pa-glass-surface--${tint} ${className}`.trim()}
        style={{
          borderRadius: shape === 'capsule' ? '999px' : `${radius}px`,
          ...frostBackdropStyle(
            map && usesWebglFallback === false ? filterId : null,
            intensity
          ),
          ...style,
        }}
      >
        {usesWebglFallback ? (
          <canvas
            ref={webglCanvasRef}
            className="pa-glass-surface-refraction"
            aria-hidden="true"
          />
        ) : null}
        <div className="pa-glass-surface-bg" aria-hidden="true" />
        <div className="pa-glass-surface-shine" aria-hidden="true" />
        {light ? <div ref={lightRef} className="pa-glass-surface-light" aria-hidden="true" /> : null}
        <div className="pa-glass-surface-content">{children}</div>
      </div>
    </>
  );
}
