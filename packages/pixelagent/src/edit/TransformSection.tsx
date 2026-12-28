import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { ElementLabel } from '../ui/ElementLabel';
import { EditSection } from './EditSection';
import { boxOutline, type ObjectTransform, type Point } from './threeObject';
import { snapAngle, type ThreeObjectApi } from './useThreeObject';

const AXES = ['x', 'y', 'z'] as const;
const ROWS: Array<{ key: keyof ObjectTransform; name: string; step: number; unit: string }> = [
  { key: 'position', name: 'Position', step: 0.01, unit: '' },
  { key: 'rotation', name: 'Rotation', step: 1, unit: '°' },
  { key: 'scale', name: 'Scale', step: 0.01, unit: '' },
];
const PIXELS_PER_STEP = 3;

const tidy = (value: number) => String(Number(value.toFixed(2)));

interface NumberCellProps {
  axis: string;
  label: string;
  value: number;
  step: number;
  unit: string;
  /** Rotation only: Shift rounds a dragged value to 15 degrees. */
  snaps: boolean;
  /** Rotation only: this is the axis the turn knob is on. */
  knobbed: boolean;
  onChange: (next: number) => void;
  /** Tells the outline which axis the pointer is on, so it can show it on the object. */
  onActive: (active: boolean) => void;
  /** Called when the value is grabbed or focused, not on a passing hover. */
  onUse?: () => void;
}

/**
 * A number that is dragged sideways to change it and clicked to type into it,
 * the way 3D tools do it: the matrix has no room for a separate drag handle.
 */
function NumberCell({
  axis,
  label,
  value,
  step,
  unit,
  snaps,
  knobbed,
  onChange,
  onActive,
  onUse,
}: NumberCellProps) {
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; start: number; moved: boolean } | null>(null);
  const [typed, setTyped] = useState<{ text: string; value: number } | null>(null);
  const [focused, setFocused] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const draft = typed && Math.abs(typed.value - value) <= step ? typed.text : null;

  useEffect(() => {
    if (focused) input.current?.select();
  }, [focused]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.target === input.current || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, start: value, moved: false };
    onUse?.();
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const steps = Math.round((e.clientX - d.x) / PIXELS_PER_STEP);
    if (!d.moved && steps === 0) return;
    d.moved = true;
    setScrubbing(true);
    const next = d.start + steps * step;
    onChange(snaps ? snapAngle(next, e.shiftKey) : Number(next.toFixed(4)));
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    setScrubbing(false);
    if (d && !d.moved) input.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.stopPropagation();
      e.currentTarget.blur();
      return;
    }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    setTyped(null);
    onChange(value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
  };

  return (
    <div
      className={`pa-three-cell${scrubbing ? ' pa-three-cell--scrubbing' : ''}${knobbed ? ' pa-three-cell--knobbed' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerEnter={() => onActive(true)}
      onPointerLeave={() => onActive(false)}
    >
      <span className="pa-field-input-icon pa-three-axis" aria-hidden="true">
        {axis}
      </span>
      <input
        ref={input}
        className="pa-input"
        type="text"
        inputMode="decimal"
        aria-label={label}
        spellCheck={false}
        value={draft ?? (focused ? tidy(value) : `${tidy(value)}${unit}`)}
        onChange={(e) => {
          const next = Number(e.target.value);
          const usable = e.target.value.trim() !== '' && Number.isFinite(next);
          setTyped({ text: e.target.value, value: usable ? next : value });
          if (usable) onChange(next);
        }}
        onFocus={() => {
          setFocused(true);
          onActive(true);
          onUse?.();
        }}
        onBlur={() => {
          setFocused(false);
          onActive(false);
          setTyped(null);
        }}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}

function IconLock({ closed }: { closed: boolean }) {
  return (
    <svg
      className="pa-edit-section-action-icon"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <rect x="3.5" y="7.5" width="9" height="6" rx="1.5" />
      <path d={closed ? 'M5.5 7.5V5.5a2.5 2.5 0 0 1 5 0v2' : 'M5.5 7.5V5.5a2.5 2.5 0 0 1 4.8-1'} />
    </svg>
  );
}

/**
 * Turns the object around one axis: once the pointer has moved, the angle is
 * where it is around the knob. A click without a drag switches to the next
 * axis, and using a rotation value switches to that value's axis; the letter
 * says which one it is on. Shift snaps to 15 degrees.
 */
function TurnKnob({
  axis,
  value,
  onChange,
  onNextAxis,
  onActive,
}: {
  axis: string;
  value: number;
  onChange: (next: number) => void;
  onNextAxis: () => void;
  onActive: (active: boolean) => void;
}) {
  const press = useRef<{ x: number; y: number; turned: boolean } | null>(null);
  const turn = (e: PointerEvent<HTMLButtonElement>) => {
    const from = press.current;
    if (!from) return;
    if (!from.turned && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 3) return;
    from.turned = true;
    const box = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (box.left + box.width / 2);
    const dy = e.clientY - (box.top + box.height / 2);
    const degrees = Math.round((Math.atan2(dx, -dy) * 180) / Math.PI);
    onChange(snapAngle(degrees, e.shiftKey));
  };
  const release = () => {
    if (press.current && !press.current.turned) onNextAxis();
    press.current = null;
    onActive(false);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onNextAxis();
      return;
    }
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    onChange(value + step * (e.shiftKey ? 15 : 1));
  };
  return (
    <button
      type="button"
      className="pa-edit-section-action pa-three-knob"
      role="slider"
      aria-label={`Turn around ${axis}`}
      aria-valuenow={Math.round(value)}
      aria-valuemin={-180}
      aria-valuemax={180}
      title={`Drag to turn around ${axis}. Click for the next axis.`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        press.current = { x: e.clientX, y: e.clientY, turned: false };
        onActive(true);
      }}
      onPointerMove={turn}
      onPointerUp={release}
      onPointerCancel={() => {
        press.current = null;
        onActive(false);
      }}
      onKeyDown={onKeyDown}
    >
      <span className="pa-three-knob-dial" style={{ transform: `rotate(${value}deg)` }} />
      <span className="pa-three-knob-axis" aria-hidden="true">
        {axis}
      </span>
    </button>
  );
}

/**
 * Position, rotation and scale of the picked three.js object as one aligned
 * matrix, with the trail of objects around it to step out to a parent.
 */
export function TransformSection({ three }: { three: ThreeObjectApi }) {
  const { picked, current, linked, setLinked, setAxis, select, setActiveAxis } = three;
  const [knobAxis, setKnobAxis] = useState(1);
  if (!picked || !current) {
    return (
      <EditSection title="Transform" active>
        <p className="pa-edit-inline-hint">Click a 3D object inside this canvas to move, turn or scale it.</p>
      </EditSection>
    );
  }
  return (
    <EditSection title="Transform" active>
      {picked.path.length > 1 ? (
        <nav className="pa-three-trail" aria-label="Object hierarchy">
          {picked.path.map((object, i) => (
            <Fragment key={object.uuid}>
              {i > 0 ? (
                <svg width="6" height="8" viewBox="0 0 6 8" fill="none" aria-hidden="true">
                  <path d="M1 1l3.5 3L1 7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
              ) : null}
              <button
                type="button"
                className="pa-three-crumb"
                aria-current={object === picked.object ? 'true' : undefined}
                onClick={() => select(object)}
              >
                {object.name || object.type}
              </button>
            </Fragment>
          ))}
        </nav>
      ) : null}

      <div className="pa-field-grid">
        {ROWS.map(({ key, name, step, unit }) => (
          <div key={key} className="pa-field-stack pa-field-wide">
            <span className="pa-edit-field-label">{name}</span>
            <div className="pa-three-cells">
              {AXES.map((axis, i) => (
                <NumberCell
                  key={axis}
                  axis={axis.toUpperCase()}
                  label={`${name} ${axis.toUpperCase()}`}
                  value={current[key][i]}
                  step={step}
                  unit={unit}
                  snaps={key === 'rotation'}
                  knobbed={key === 'rotation' && i === knobAxis}
                  onChange={(v) => setAxis(key, i, key === 'scale' ? Math.max(0, v) : v)}
                  onActive={(active) => setActiveAxis(active ? i : null)}
                  onUse={key === 'rotation' ? () => setKnobAxis(i) : undefined}
                />
              ))}
              {key === 'rotation' ? (
                <TurnKnob
                  axis={AXES[knobAxis].toUpperCase()}
                  value={current.rotation[knobAxis]}
                  onChange={(v) => setAxis('rotation', knobAxis, v)}
                  onNextAxis={() => setKnobAxis((knobAxis + 1) % 3)}
                  onActive={(active) => setActiveAxis(active ? knobAxis : null)}
                />
              ) : null}
              {key === 'scale' ? (
                <button
                  type="button"
                  className="pa-edit-section-action"
                  aria-label="Keep proportions"
                  aria-pressed={linked}
                  title={linked ? 'Proportions are locked' : 'Lock proportions'}
                  onClick={() => setLinked(!linked)}
                >
                  <IconLock closed={linked} />
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      <p className="pa-edit-inline-hint pa-three-hint">
        Drag to turn, a corner to scale. Double-click goes inside, <kbd className="pa-kbd">Esc</kbd> back
        out. <kbd className="pa-kbd">Shift</kbd> snaps to 15°.
      </p>
    </EditSection>
  );
}

function BoxEdges({
  corners,
  hover = false,
  activeAxis = null,
}: {
  corners: Point[];
  hover?: boolean;
  activeAxis?: number | null;
}) {
  const { front, back, axes } = boxOutline(corners);
  const path = (edges: Array<[Point, Point]>) =>
    edges.map(([a, b]) => `M${a.x} ${a.y}L${b.x} ${b.y}`).join('');
  return (
    <svg
      className={`pa-three-outline${hover ? ' pa-three-outline--hover' : ''}`}
      aria-hidden="true"
    >
      <path className="pa-three-edge--back" d={path(back)} />
      <path d={path(front)} />
      {hover
        ? null
        : axes.map(([from, to], i) => (
            <g
              key={AXES[i]}
              className={`pa-three-axis--${AXES[i]}`}
              data-active={activeAxis === null ? undefined : activeAxis === i}
            >
              <path d={path([[from, to]])} />
              <circle cx={to.x} cy={to.y} r="3.5" />
            </g>
          ))}
    </svg>
  );
}

/**
 * The box that follows the pointer, and the picked object's box with its name,
 * its own X, Y and Z axes in red, green and blue, and its scale handles.
 */
export function ThreeObjectOutline({ three }: { three: ThreeObjectApi }) {
  const { hover, box, picked, activeAxis, resizeHandleProps } = three;
  const handles = box ? boxOutline(box).handles : [];
  const middle = {
    x: handles.reduce((sum, p) => sum + p.x, 0) / 4,
    y: handles.reduce((sum, p) => sum + p.y, 0) / 4,
  };
  return (
    <>
      {hover ? <BoxEdges corners={hover.box} hover /> : null}
      {box ? <BoxEdges corners={box} activeAxis={activeAxis} /> : null}
      {[hover && { ...hover, key: 'hover' }, box && picked && { box, picked, key: 'picked' }].map(
        (shown) =>
          shown ? (
            <div
              key={shown.key}
              className="pa-tooltip"
              style={{
                left: Math.max(4, Math.min(...shown.box.map((p) => p.x))),
                top: Math.max(4, Math.min(...shown.box.map((p) => p.y)) - 30),
              }}
            >
              <ElementLabel tag={shown.picked.tagName} label={shown.picked.label} />
            </div>
          ) : null
      )}
      {handles.map(({ x, y }, i) => (
        <button
          key={i}
          type="button"
          className="pa-three-handle"
          aria-label="Scale"
          style={{
            left: x,
            top: y,
            cursor: x < middle.x === y < middle.y ? 'nwse-resize' : 'nesw-resize',
          }}
          {...resizeHandleProps}
        />
      ))}
    </>
  );
}
