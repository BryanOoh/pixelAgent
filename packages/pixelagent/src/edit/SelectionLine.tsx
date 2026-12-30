import { useEffect, useRef } from 'react';

/** How far outside the element the line sits. */
const GAP = 2.5;
/** Width of the dark line and of the light line that runs along its outer side. */
const LINE_WIDTH = 1.25;
/** How near the pointer has to come, in px, before the corner marks start to join. They meet at half this distance, where the nearest side starts to bow. */
const REACH = 90;
const CORNER_ARM = 12;
/** How far a side bows at most, in px. A small element bows less: a quarter of its shorter side. */
const BOW_HEIGHT = 10;
/** How far along the side the bow keeps its height on each side of its peak, in px. */
const BOW_SHOULDER = 60;
/** Share of the remaining distance the corner marks cover in a sixtieth of a second, so they ease after the pointer. */
const EASE = 0.22;
/** A bow lower than this, in px, counts as flat. */
const FLAT = 0.3;

type Point = [number, number];

/** One step of a damped spring: where `from` is after `dt` seconds on its way to `to`, and its new speed. */
function spring(
  from: number,
  speed: number,
  to: number,
  stiffness: number,
  damping: number,
  dt: number
): [number, number] {
  const next = speed + (stiffness * (to - from) - damping * speed) * dt;
  return [from + next * dt, next];
}

function smooth(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

interface Side {
  from: Point;
  along: Point;
  out: Point;
  length: number;
}

/** A side's bow: how far it stands out, and where along the side its peak is. */
export interface Swell {
  height: number;
  at: number;
}

function sidesOf(width: number, height: number, outset = 0): Side[] {
  const x0 = -GAP - outset;
  const y0 = -GAP - outset;
  const x1 = width + GAP + outset;
  const y1 = height + GAP + outset;
  return [
    { from: [x0, y0], along: [1, 0], out: [0, -1], length: x1 - x0 },
    { from: [x1, y0], along: [0, 1], out: [1, 0], length: y1 - y0 },
    { from: [x1, y1], along: [-1, 0], out: [0, 1], length: x1 - x0 },
    { from: [x0, y1], along: [0, -1], out: [-1, 0], length: y1 - y0 },
  ];
}

function at(side: Side, along: number, out = 0): string {
  const x = side.from[0] + side.along[0] * along + side.out[0] * out;
  const y = side.from[1] + side.along[1] * along + side.out[1] * out;
  return `${x.toFixed(1)},${y.toFixed(1)}`;
}

/** Where on a side the pointer is nearest, and how far away it is. */
function nearestOn(side: Side, x: number, y: number): { along: number; distance: number } {
  const dx = x - side.from[0];
  const dy = y - side.from[1];
  const along = Math.max(0, Math.min(side.length, dx * side.along[0] + dy * side.along[1]));
  const px = side.from[0] + side.along[0] * along;
  const py = side.from[1] + side.along[1] * along;
  return { along, distance: Math.hypot(x - px, y - py) };
}

/**
 * The outline of a `width` by `height` box as an SVG path. `join` runs from 0,
 * four corner marks, to 1, where the marks have met and the outline is closed.
 * Only a closed outline shows its `swells`, one per side from the top clockwise:
 * each side bows from corner to corner, like a string pulled at the peak.
 * `outset` draws the same outline that many px further out, for the light line
 * that runs along the dark one; its marks end where the dark marks end.
 */
export function selectionLinePath(
  width: number,
  height: number,
  join: number,
  swells: Swell[],
  outset = 0
): string {
  const sides = sidesOf(width, height, outset);
  let d = '';
  if (join < 1) {
    const reach = (side: Side) => {
      const inner = side.length - outset * 2;
      const arm = Math.min(CORNER_ARM, inner / 4);
      return arm + join * (inner / 2 - arm) + outset;
    };
    for (const [i, side] of sides.entries()) {
      const previous = sides[(i + 3) % 4];
      d += `M${at(previous, previous.length - reach(previous))} L${at(side, 0)} L${at(side, reach(side))} `;
    }
    return d.trimEnd();
  }
  for (const [i, side] of sides.entries()) {
    const peak = Math.max(8, Math.min(side.length - 8, swells[i].at + outset));
    const h = swells[i].height;
    const before = Math.min(BOW_SHOULDER, peak / 2);
    const after = Math.min(BOW_SHOULDER, (side.length - peak) / 2);
    d +=
      `${i === 0 ? 'M' : 'L'}${at(side, 0)} ` +
      `C${at(side, peak / 2)} ${at(side, peak - before, h)} ${at(side, peak, h)} ` +
      `C${at(side, peak + after, h)} ${at(side, (side.length + peak) / 2)} ${at(side, side.length)} `;
  }
  return `${d}Z`;
}

/**
 * The outline of the selected element in Edit. At rest it is four corner
 * marks over a faint full outline; as the pointer comes near the marks join
 * into a full line and the handles on the sides show (the corner ones always
 * do), and closer still the side nearest the pointer bows towards it.
 * Without a hovering pointer, or with reduced motion, it is a plain full line.
 */
export function SelectionLine() {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current!;
    const host = svg.parentElement!;
    const [traceHalo, trace, halo, ink] = Array.from(svg.querySelectorAll('path'));
    const still =
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !window.matchMedia('(hover: hover)').matches;

    let pointer: Point = [-9999, -9999];
    let onHandle = false;
    let near = still ? 1 : 0;
    const swells: Swell[] = [0, 1, 2, 3].map(() => ({ height: 0, at: 0 }));
    const speeds = swells.map(() => ({ lift: 0, slide: 0 }));
    const move = (event: PointerEvent) => {
      const target = event.composedPath()[0];
      // A pointer on a panel or the toolbar, or dragging one, is not near the
      // element behind it: only the page and the marks drawn on it count.
      const onChrome =
        target instanceof Element &&
        !!target.closest('.pa-root') &&
        !target.closest('.pa-edit-outlines, .pa-reorder-target');
      pointer = onChrome ? [-9999, -9999] : [event.clientX, event.clientY];
      // A size handle sits on the straight line, so the line stays flat while one is aimed at or dragged.
      onHandle = target instanceof Element && target.classList.contains('pa-size-handle');
    };
    if (!still) window.addEventListener('pointermove', move, { passive: true });

    let drawn = '';
    let shownJoin = '';
    let frame = 0;
    let last = performance.now();
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const box = host.getBoundingClientRect();
      const x = pointer[0] - box.left;
      const y = pointer[1] - box.top;
      const now = performance.now();
      const dt = Math.min(1 / 30, (now - last) / 1000);
      last = now;

      if (!still) {
        const outside = Math.hypot(Math.max(-x, 0, x - box.width), Math.max(-y, 0, y - box.height));
        // The marks stay joined until every bow has come to rest, so a bow never ends in a gap.
        const held = swells.some((swell, i) => Math.abs(swell.height) > FLAT || Math.abs(speeds[i].lift) > 4)
          ? 0.5
          : 0;
        near += (Math.max(held, 1 - outside / REACH) - near) * (1 - (1 - EASE) ** (dt * 60));
      }
      const join = Math.min(1, near * 2);
      const joined = join.toFixed(2);
      if (joined !== shownJoin) {
        shownJoin = joined;
        host.style.setProperty('--pa-line-join', joined);
      }

      const most = Math.min(BOW_HEIGHT, Math.min(box.width, box.height) / 4);
      for (const [i, side] of sidesOf(box.width, box.height).entries()) {
        const hit = nearestOn(side, x, y);
        const pull = Math.max(0, 1 - hit.distance / REACH);
        // The bow lets go as the pointer lines up with a handle, so the handle is left on a flat line.
        const toHandle = Math.min(hit.along, Math.abs(hit.along - side.length / 2), side.length - hit.along);
        const rise =
          join < 1 || onHandle ? 0 : (Math.max(0, pull * pull - 0.25) / 0.75) * smooth((toHandle - 8) / 24);
        const swell = swells[i];
        const speed = speeds[i];
        [swell.height, speed.lift] = spring(swell.height, speed.lift, most * rise, 210, 17, dt);
        if (rise === 0 && Math.abs(swell.height) < 0.01 && Math.abs(speed.lift) < 0.5) {
          swell.height = 0;
          speed.lift = 0;
        }
        if (rise === 0) continue;
        if (Math.abs(swell.height) < FLAT) {
          swell.at = hit.along;
          speed.slide = 0;
        } else {
          [swell.at, speed.slide] = spring(swell.at, speed.slide, hit.along, 260, 28, dt);
        }
      }

      const d = selectionLinePath(box.width, box.height, join, swells);
      if (d === drawn) return;
      drawn = d;
      halo.setAttribute('d', selectionLinePath(box.width, box.height, join, swells, LINE_WIDTH));
      ink.setAttribute('d', d);
      traceHalo.setAttribute('d', selectionLinePath(box.width, box.height, 1, swells, LINE_WIDTH));
      trace.setAttribute('d', selectionLinePath(box.width, box.height, 1, swells));
    };
    draw();

    return () => {
      window.removeEventListener('pointermove', move);
      cancelAnimationFrame(frame);
      host.style.removeProperty('--pa-line-join');
    };
  }, []);

  return (
    <svg className="pa-selection-line" ref={svgRef} aria-hidden="true">
      <g className="pa-selection-line-trace">
        <path className="pa-selection-line-halo" />
        <path className="pa-selection-line-ink" />
      </g>
      <path className="pa-selection-line-halo" />
      <path className="pa-selection-line-ink" />
    </svg>
  );
}
