import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { ElementState, StyleChange, TargetScope } from '@pixelagent/shared';
import { getPreviewTargets, readStateRuleDeclarations } from '@pixelagent/shared';
import { EditSection } from './EditSection';
import { PropertyField } from './PropertyField';
import { useScrub } from './useScrub';
import {
  EASING_PRESETS,
  isMotionProperty,
  easingPoints,
  findNearbyMotion,
  formatDuration,
  formatEasing,
  linearStops,
  springBounce,
  springEasing,
  SPRING_DEFAULT_BOUNCE,
  SPRING_MAX_BOUNCE,
  readMotionRows,
  scaleTimes,
  splitList,
  parseTime,
  withRowValue,
  type MotionField,
  type MotionRow,
} from './motion';


const TIME_PROPERTIES = [
  'transition-duration',
  'transition-delay',
  'animation-duration',
  'animation-delay',
];

const SPEED_PRESETS = [0.5, 1, 1.5, 2];

const PLAYBACK_RATES = [1, 0.25, 0.05];

const PREVIEW_STATES = ['hover', 'focus', 'active'] as const;

/** Batches of inline style writes within the watch window that mark an element as animated from script. */
const JS_DRIVEN_WRITES = 8;
const JS_DRIVEN_WATCH_MS = 400;

interface MotionSectionProps {
  selectedElement: Element;
  values: Record<string, string>;
  pendingChanges: StyleChange[];
  onChange: (changes: Record<string, string>) => void;
  targetScope: TargetScope;
  elementState: ElementState;
  onElementStateChange: (state: ElementState) => void;
  onSelectElement: (el: Element) => void;
  /** Present while a state is pinned: Replay then drops and restores the pin, which re-runs every transition the pin drives. */
  pin?: { release: () => void; hold: () => void } | null;
}

export function MotionSection({
  selectedElement,
  values,
  pendingChanges,
  onChange,
  targetScope,
  elementState,
  onElementStateChange,
  onSelectElement,
  pin,
}: MotionSectionProps) {
  const rows = readMotionRows(values);
  const nearby = useMemo(
    () => (rows.length === 0 ? findNearbyMotion(selectedElement) : []),
    [selectedElement, rows.length]
  );
  const [jsDriven, setJsDriven] = useState(false);
  const [openCurve, setOpenCurve] = useState<string | null>(null);
  const returnTo = useRef<ElementState | null>(null);

  const running = () =>
    getPreviewTargets(selectedElement, targetScope).flatMap((el) => el.getAnimations());

  const [slowed, setSlowed] = useState({ element: selectedElement, rate: 1 });
  const playback = slowed.element === selectedElement ? slowed.rate : 1;

  useEffect(() => {
    if (playback === 1) return;
    const inPreview = () =>
      getPreviewTargets(selectedElement, targetScope).flatMap((el) =>
        el.getAnimations({ subtree: true })
      );
    const slow = (started: boolean) => {
      for (const a of inPreview()) {
        if (a.playbackRate === playback) continue;
        a.playbackRate = playback;
        if (started && a instanceof CSSTransition) a.currentTime = 0;
      }
    };
    const onStart = () => slow(true);
    slow(false);
    document.addEventListener('transitionrun', onStart);
    document.addEventListener('animationstart', onStart);
    return () => {
      document.removeEventListener('transitionrun', onStart);
      document.removeEventListener('animationstart', onStart);
      for (const a of inPreview()) a.playbackRate = 1;
    };
  }, [playback, selectedElement, targetScope]);

  useEffect(() => {
    if (
      selectedElement
        .getAnimations()
        .some((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition))
    ) {
      setJsDriven(true);
      return;
    }
    let writes = 0;
    const observer = new MutationObserver(() => {
      writes += 1;
      if (writes >= JS_DRIVEN_WRITES) setJsDriven(true);
    });
    observer.observe(selectedElement, { attributes: true, attributeFilter: ['style'] });
    const timer = window.setTimeout(() => observer.disconnect(), JS_DRIVEN_WATCH_MS);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [selectedElement]);

  useEffect(() => {
    const back = returnTo.current;
    if (back === null) return;
    if (back === elementState) returnTo.current = null;
    const frame = requestAnimationFrame(() => {
      const transitions = running();
      if (back === elementState) return;
      void Promise.allSettled(transitions.map((a) => a.finished)).then(() =>
        onElementStateChange(back)
      );
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elementState]);

  useEffect(
    () => () => {
      if (returnTo.current !== null) onElementStateChange(returnTo.current);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedElement]
  );

  const replay = () => {
    for (const a of running()) {
      if (!(a instanceof CSSAnimation)) continue;
      a.currentTime = 0;
      a.play();
    }
    if (!rows.some((row) => row.kind === 'transition') || returnTo.current !== null) return;
    if (pin) {
      pin.release();
      requestAnimationFrame(() => {
        const transitions = document.getAnimations().filter((a) => a instanceof CSSTransition);
        void Promise.allSettled(transitions.map((a) => a.finished)).then(() => pin.hold());
      });
      return;
    }
    returnTo.current = elementState;
    const state =
      PREVIEW_STATES.find(
        (s) => Object.keys(readStateRuleDeclarations(selectedElement, s)).length > 0
      ) ?? 'hover';
    onElementStateChange(elementState === 'normal' ? state : 'normal');
  };

  const iterations = getComputedStyle(selectedElement).animationIterationCount.split(', ');

  const set = (row: MotionRow, field: MotionField, value: string) =>
    onChange({ [`${row.kind}-${field}`]: withRowValue(values, row.kind, row.index, field, value) });

  const original = Object.fromEntries(
    pendingChanges
      .filter((change) => isMotionProperty(change.property))
      .map((change) => [change.property, change.oldValue])
  );

  const times = TIME_PROPERTIES.filter((property) =>
    /[1-9]/.test(original[property] ?? values[property] ?? '')
  );
  const first = (property: string, list: string) => {
    const at = splitList(original[property] ?? values[property]).findIndex((time) => parseTime(time));
    return parseTime(splitList(list)[at] ?? '') || 1;
  };
  const factor = times[0]
    ? Math.round(
        (first(times[0], original[times[0]] ?? values[times[0]]) / first(times[0], values[times[0]])) * 100
      ) / 100
    : 1;
  const setFactor = (next: number) =>
    onChange(
      Object.fromEntries(
        times.map((property) => {
          const from = original[property] ?? values[property];
          return [property, next === 1 ? from : scaleTimes(from, next)];
        })
      )
    );
  const longest = Math.max(
    0,
    ...times
      .filter((property) => property.endsWith('duration'))
      .flatMap((property) =>
        splitList(original[property] ?? values[property]).map((time) => parseTime(time) ?? 0)
      )
  );
  const [factorDraft, setFactorDraft] = useState<string | null>(null);
  const factorScrub = useScrub({
    getValue: () => factor,
    min: 0.1,
    max: 10,
    step: 0.05,
    onChange: (next) => setFactor(Math.round(next * 100) / 100),
  });

  return (
    <EditSection
      title="Motion"
      active
      headerAction={
        rows.length > 0 ? (
          <span className="pa-motion-actions">
            <button
              type="button"
              className="pa-motion-replay"
              aria-label="Reset motion"
              title="Put this element's timing back"
              disabled={Object.keys(original).length === 0}
              onClick={() => onChange(original)}
            >
              Reset
            </button>
            <button
              type="button"
              className={`pa-motion-replay${playback === 1 ? '' : ' pa-motion-replay--on'}`}
              aria-label="Preview speed"
              title="Slow the preview down. The timing that Apply writes stays the same"
              onClick={() =>
                setSlowed({
                  element: selectedElement,
                  rate: PLAYBACK_RATES[(PLAYBACK_RATES.indexOf(playback) + 1) % PLAYBACK_RATES.length],
                })
              }
            >
              {playback * 100}%
            </button>
            <button type="button" className="pa-motion-replay" onClick={replay}>
              Replay
            </button>
          </span>
        ) : null
      }
    >
      {jsDriven ? (
        <p className="pa-edit-inline-hint">
          This animation is driven by JavaScript and cannot be edited here.
        </p>
      ) : null}
      {rows.length === 0 && !jsDriven ? (
        <>
          <p className="pa-edit-inline-hint">No CSS transition or animation on this element.</p>
          {nearby.length > 0 ? (
            <div className="pa-motion-nearby">
              <span className="pa-edit-inline-hint">Motion nearby:</span>
              {nearby.map((found) => (
                <button
                  key={found.label}
                  type="button"
                  className="pa-motion-replay"
                  onClick={() => onSelectElement(found.element)}
                >
                  {found.label}
                </button>
              ))}
            </div>
          ) : null}
        </>
      ) : null}
      {rows.length > 0 ? (
        <div className="pa-field-stack">
          <span
            className={`pa-edit-field-label pa-scrub-label${factorScrub.scrubbing ? ' pa-scrub-label--active' : ''}`}
            data-hint="Drag to adjust"
            {...factorScrub.handleProps}
          >
            Speed
          </span>
          <span className="pa-motion-speed">
            <input
              className="pa-input pa-prop-scrub-value"
              type="text"
              aria-label="Speed value"
              spellCheck={false}
              value={factorDraft ?? `${factor}×`}
              onChange={(e) => {
                setFactorDraft(e.target.value);
                const next = parseFloat(e.target.value);
                if (next > 0) setFactor(next);
              }}
              onBlur={() => setFactorDraft(null)}
            />
            <span className="pa-motion-speed-end">
              {longest > 0 ? (
                <span title="The longest duration at this speed">
                  {formatDuration(longest / factor)}
                </span>
              ) : null}
              <select
                aria-label="Speed presets"
                value=""
                onChange={(e) => setFactor(Number(e.target.value))}
              >
                <option value="" hidden />
                {SPEED_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}×{longest > 0 ? ` · ${formatDuration(longest / preset)}` : ''}
                  </option>
                ))}
              </select>
            </span>
          </span>
        </div>
      ) : null}
      {rows.map((row) => {
        const rowKey = `${row.kind}-${row.index}`;
        const points = easingPoints(row.easing);
        const stops = points ? null : linearStops(row.easing);
        const bounce = stops ? springBounce(row.easing) : null;
        const spring = bounce === null ? springEasing(SPRING_DEFAULT_BOUNCE) : row.easing;
        const loops = row.kind === 'animation' && iterations[row.index % iterations.length] === 'infinite';
        return (
          <div key={rowKey} className="pa-motion-row pa-field-grid">
            <p
              className="pa-edit-inline-hint pa-field-wide"
              title={loops ? 'A loop is eased between its keyframes, once per cycle if it has two' : undefined}
            >
              {row.kind} · {row.name}
              {loops ? ' · loops' : ''}
            </p>
            <PropertyField
              property={`${row.kind}-duration`}
              label="Duration"
              value={row.duration}
              onChange={(v) => set(row, 'duration', v)}
            />
            <PropertyField
              property={`${row.kind}-delay`}
              label="Delay"
              value={row.delay}
              onChange={(v) => set(row, 'delay', v)}
            />
            <label className="pa-field-stack pa-field-wide">
              <span className="pa-edit-field-label">Easing</span>
              <span className="pa-motion-easing">
                {points || stops ? (
                  <button
                    type="button"
                    className="pa-motion-curve-toggle"
                    aria-label="Edit easing curve"
                    aria-expanded={openCurve === rowKey}
                    title="Edit curve"
                    onClick={(e) => {
                      e.preventDefault();
                      setOpenCurve(openCurve === rowKey ? null : rowKey);
                    }}
                  >
                    <svg
                      className="pa-motion-curve"
                      viewBox="-0.45 -0.65 1.9 1.9"
                      aria-hidden="true"
                    >
                      <path className="pa-motion-curve-frame" d="M0 1H1V0" />
                      <path
                        d={
                          points
                            ? `M0 1C${points[0]} ${1 - points[1]} ${points[2]} ${1 - points[3]} 1 0`
                            : `M${stops!.map((y, i) => `${i / (stops!.length - 1)} ${1 - y}`).join('L')}`
                        }
                      />
                    </svg>
                  </button>
                ) : null}
                <select
                  className="pa-select"
                  title={row.easing}
                  value={row.easing}
                  onChange={(e) => {
                    set(row, 'timing-function', e.target.value);
                    if (e.target.value === spring) setOpenCurve(rowKey);
                  }}
                >
                  {EASING_PRESETS.map((easing) => (
                    <option key={easing} value={easing}>
                      {easing}
                    </option>
                  ))}
                  <option value={spring}>{bounce === null ? 'spring' : `spring ${bounce}`}</option>
                  {EASING_PRESETS.includes(row.easing) || bounce !== null ? null : (
                    <option value={row.easing}>{row.easing}</option>
                  )}
                </select>
              </span>
            </label>
            {(points || stops) && openCurve === rowKey ? (
              <>
                {points ? (
                  <EasingEditor
                    points={points}
                    onChange={(next) => set(row, 'timing-function', formatEasing(next))}
                  />
                ) : null}
                {stops ? (
                  <SpringEditor
                    stops={stops}
                    bounce={bounce}
                    onChange={(next) => set(row, 'timing-function', springEasing(next))}
                  />
                ) : null}
              </>
            ) : null}
          </div>
        );
      })}
    </EditSection>
  );
}

const GRAPH = {
  width: 200,
  height: 206,
  left: 40,
  span: 120,
  base: 152,
  unit: 90,
  minY: -0.5,
  maxY: 1.6,
};
const graphX = (x: number) => GRAPH.left + x * GRAPH.span;
const graphY = (y: number) => GRAPH.base - y * GRAPH.unit;

type Bezier = [number, number, number, number];

/** Top of the spring graph in easing units: the largest bounce peaks at 1.25. */
const SPRING_GRAPH_TOP = 1.3;

function SpringEditor({
  stops,
  bounce,
  onChange,
}: {
  stops: number[];
  bounce: number | null;
  onChange: (bounce: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const scrub = useScrub({
    getValue: () => bounce ?? SPRING_DEFAULT_BOUNCE,
    min: 0,
    max: SPRING_MAX_BOUNCE,
    step: 0.01,
    onChange: (next) => onChange(Math.round(next * 100) / 100),
  });
  return (
    <>
      <div className="pa-field-stack pa-field-wide">
        <span
          className={`pa-edit-field-label pa-scrub-label${scrub.scrubbing ? ' pa-scrub-label--active' : ''}`}
          data-hint="Drag to adjust"
          {...scrub.handleProps}
        >
          Bounce
        </span>
        <input
          className="pa-input pa-prop-scrub-value"
          type="text"
          aria-label="Bounce value"
          spellCheck={false}
          value={draft ?? (bounce === null ? '' : String(bounce))}
          onChange={(e) => {
            setDraft(e.target.value);
            const next = parseFloat(e.target.value);
            if (next >= 0) onChange(next);
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            setDraft(null);
            const step = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 0.1 : 0.01);
            onChange(Math.round(((bounce ?? SPRING_DEFAULT_BOUNCE) + step) * 100) / 100);
          }}
        />
      </div>
      <div className="pa-motion-graph pa-motion-graph--spring">
        <svg viewBox={`0 ${graphY(SPRING_GRAPH_TOP)} ${GRAPH.width} ${SPRING_GRAPH_TOP * GRAPH.unit + 8}`}>
          <rect
            className="pa-motion-graph-frame"
            x={graphX(0)}
            y={graphY(1)}
            width={GRAPH.span}
            height={GRAPH.unit}
          />
          <path
            className="pa-motion-graph-curve"
            d={`M${stops.map((y, i) => `${graphX(i / (stops.length - 1))} ${graphY(y)}`).join('L')}`}
          />
        </svg>
        <p className="pa-motion-graph-values">
          <span>{stops.length} points</span>
          <span>Rests as Duration ends</span>
        </p>
      </div>
    </>
  );
}

function EasingEditor({
  points,
  onChange,
}: {
  points: Bezier;
  onChange: (points: Bezier) => void;
}) {
  const move = (handle: 0 | 1, x: number, y: number) => {
    const next: Bezier = [...points];
    next[handle * 2] = Math.min(1, Math.max(0, x));
    next[handle * 2 + 1] = Math.min(GRAPH.maxY, Math.max(GRAPH.minY, y));
    onChange(next);
  };

  const dragging = useRef<{ handle: 0 | 1; from: [number, number] } | null>(null);
  const at = (e: PointerEvent<SVGSVGElement>): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    const scale = GRAPH.width / box.width;
    return [
      ((e.clientX - box.left) * scale - GRAPH.left) / GRAPH.span,
      (GRAPH.base - (e.clientY - box.top) * scale) / GRAPH.unit,
    ];
  };
  const drag = (e: PointerEvent<SVGSVGElement>) => {
    const held = dragging.current;
    if (!held || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const [x, y] = at(e);
    const [fromX, fromY] = held.from;
    const sideways = Math.abs(x - fromX) * GRAPH.span > Math.abs(y - fromY) * GRAPH.unit;
    if (!e.shiftKey) move(held.handle, x, y);
    else if (sideways) move(held.handle, x, fromY);
    else move(held.handle, fromX, y);
  };
  const grab = (e: PointerEvent<SVGSVGElement>) => {
    const [x, y] = at(e);
    const far = (handle: 0 | 1) =>
      Math.hypot((points[handle * 2] - x) * GRAPH.span, (points[handle * 2 + 1] - y) * GRAPH.unit);
    const handle = far(1) < far(0) ? 1 : 0;
    dragging.current = { handle, from: [points[handle * 2], points[handle * 2 + 1]] };
    e.currentTarget.setPointerCapture(e.pointerId);
    drag(e);
  };

  const nudge = (handle: 0 | 1) => (e: KeyboardEvent<SVGCircleElement>) => {
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-0.05, 0],
      ArrowRight: [0.05, 0],
      ArrowUp: [0, 0.05],
      ArrowDown: [0, -0.05],
    };
    const by = step[e.key];
    if (!by) return;
    e.preventDefault();
    move(handle, points[handle * 2] + by[0], points[handle * 2 + 1] + by[1]);
  };

  const [x1, y1, x2, y2] = points;
  return (
    <div className="pa-motion-graph">
      <svg
        viewBox={`0 0 ${GRAPH.width} ${GRAPH.height}`}
        onPointerDown={grab}
        onPointerMove={drag}
        onPointerUp={() => (dragging.current = null)}
      >
        <rect
          className="pa-motion-graph-frame"
          x={graphX(0)}
          y={graphY(1)}
          width={GRAPH.span}
          height={GRAPH.unit}
        />
        <path
          className="pa-motion-graph-frame"
          d={`M${graphX(0)} ${graphY(0)}L${graphX(1)} ${graphY(1)}`}
        />
        <path
          className="pa-motion-graph-arm"
          d={`M${graphX(0)} ${graphY(0)}L${graphX(x1)} ${graphY(y1)}`}
        />
        <path
          className="pa-motion-graph-arm"
          d={`M${graphX(1)} ${graphY(1)}L${graphX(x2)} ${graphY(y2)}`}
        />
        <path
          className="pa-motion-graph-curve"
          d={`M${graphX(0)} ${graphY(0)}C${graphX(x1)} ${graphY(y1)} ${graphX(x2)} ${graphY(y2)} ${graphX(1)} ${graphY(1)}`}
        />
        <circle className="pa-motion-graph-anchor" cx={graphX(0)} cy={graphY(0)} r={2.5} />
        <circle className="pa-motion-graph-anchor" cx={graphX(1)} cy={graphY(1)} r={2.5} />
        {([0, 1] as const).map((handle) => (
          <circle
            key={handle}
            className="pa-motion-graph-handle"
            cx={graphX(points[handle * 2])}
            cy={graphY(points[handle * 2 + 1])}
            r={5}
            tabIndex={0}
            role="slider"
            aria-label={handle === 0 ? 'Start control point' : 'End control point'}
            aria-valuetext={`${points[handle * 2]}, ${points[handle * 2 + 1]}`}
            onKeyDown={nudge(handle)}
          />
        ))}
      </svg>
      <p className="pa-motion-graph-values">
        <span>
          {x1}, {y1}, {x2}, {y2}
        </span>
        <span>Shift: straight</span>
      </p>
    </div>
  );
}
