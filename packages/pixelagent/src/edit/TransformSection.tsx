import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { ElementLabel } from '../ui/ElementLabel';
import { ColorField } from './ColorField';
import { EditSection } from './EditSection';
import { PropertyField } from './PropertyField';
import { SegmentedControl } from './SegmentedControl';
import {
  boxOutline,
  lightBall,
  lightCentre,
  lightMarker,
  lightPositionAt,
  aimPosition,
  frontOnMap,
  lightPositionToward,
  objectFootprint,
  orbitPosition,
  readAim,
  readOrbit,
  type LightOrbit,
  type Look,
  type LookTarget,
  type ObjectTransform,
  type Point,
  type Triple,
} from './threeObject';
import { snapAngle, type ThreeObjectApi } from './useThreeObject';

const AXES = ['x', 'y', 'z'] as const;
const ROWS: Array<{ key: keyof ObjectTransform; name: string; step: number; unit: string }> = [
  { key: 'position', name: 'Position', step: 0.01, unit: '' },
  { key: 'rotation', name: 'Rotation', step: 1, unit: '°' },
  { key: 'scale', name: 'Scale', step: 0.01, unit: '' },
];
const PIXELS_PER_STEP = 3;
const ORBIT: Array<{ key: keyof LightOrbit; name: string; mark: string; step: number; unit: string }> = [
  { key: 'angle', name: 'Angle', mark: '∠', step: 1, unit: '°' },
  { key: 'height', name: 'Height', mark: '↕', step: 0.05, unit: '' },
  { key: 'distance', name: 'Distance', mark: '↔', step: 0.05, unit: '' },
];
const FINISHES = [
  { value: 'matte', title: 'Matte', roughness: 0.9, metalness: 0, mark: '' },
  { value: 'satin', title: 'Satin', roughness: 0.5, metalness: 0, mark: 'M5.2 6.6A3.4 3.4 0 0 1 8 4.6' },
  { value: 'gloss', title: 'Gloss', roughness: 0.15, metalness: 0, mark: 'M6 6h.01' },
  { value: 'metal', title: 'Metal', roughness: 0.3, metalness: 1, mark: 'M3 6.5h10M3 9.5h10' },
] as const;
/**
 * Whole lighting setups. Directions are as the camera sees them: right, up,
 * toward the viewer. Strengths multiply what the source says, so a setup fits
 * a scene whatever its units.
 */
const SETUPS: Array<{
  value: string;
  title: string;
  main: Triple;
  back: Triple;
  power: { main: number; back: number; fill: number };
}> = [
  { value: '3-point', title: 'Three-point light', main: [-0.8, 0.7, 1], back: [0.9, 0.5, -1], power: { main: 1, back: 1, fill: 1 } },
  { value: 'Side', title: 'Side light', main: [-1, 0.25, 0.1], back: [1, 0.4, -0.6], power: { main: 1.2, back: 0.5, fill: 0.4 } },
  { value: 'Top', title: 'Top light', main: [0, 1, 0.2], back: [0, 0.3, -1], power: { main: 1.2, back: 0.6, fill: 0.5 } },
  { value: 'Back', title: 'Back light', main: [0.3, 0.6, -1], back: [-0.9, 0.3, -0.6], power: { main: 1.3, back: 1.2, fill: 0.25 } },
];
/** How long an axis arrow is on screen when its axis lies across the view. */
const ARROW_REACH = 64;
/** The light map's rim in pixels, and how many degrees below level its outer band reaches. */
const MAP_REACH = 52;
const MAP_BELOW = 30;
const DEG = 180 / Math.PI;
/** One mark per kind of three.js light, drawn in a 16 by 16 box. */
const LIGHT_MARKS: Record<string, string> = {
  DirectionalLight:
    'M8 5.4a2.6 2.6 0 1 0 0 5.2a2.6 2.6 0 0 0 0-5.2zM8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1',
  PointLight:
    'M5.2 6.8a2.8 2.8 0 1 1 5.6 0c0 1.3-.9 1.9-1.2 3.1H6.4c-.3-1.2-1.2-1.8-1.2-3.1zM6.6 12.4h2.8M7.2 14.2h1.6',
  SpotLight: 'M6.2 2.5h3.6l3.2 7.5H3zM6.5 12.8h3',
  HemisphereLight: 'M2.5 9a5.5 5.5 0 0 1 11 0zM2.5 12h11',
  RectAreaLight: 'M3.5 4.5h9v7h-9z',
  AmbientLight: 'M8 6a2 2 0 1 0 0 4a2 2 0 0 0 0-4zM8 2.2v1.2M8 12.6v1.2M2.2 8h1.2M12.6 8h1.2',
};
const LOOK_FIELDS = [
  { key: 'color', label: 'Color' },
  { key: 'opacity', label: 'Opacity', max: 1 },
  { key: 'roughness', label: 'Roughness', max: 1 },
  { key: 'metalness', label: 'Metalness', max: 1 },
  { key: 'emissive', label: 'Emissive' },
  { key: 'emissiveIntensity', label: 'Emissive intensity', max: Infinity },
  { key: 'intensity', label: 'Intensity', max: Infinity },
] as const;

const tidy = (value: number) => String(Number(value.toFixed(2)));
const lightName = (light: LookTarget) => light.object.name || light.label.replace('Light', '');
/** Switched off, or on with no strength: either way it lights nothing. */
const isDark = (look: Look) => look.visible === false || look.intensity === 0;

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
            <span
              className="pa-edit-field-label"
              title={key === 'position' ? 'Hold ⌘ or Ctrl and drag the object to move it. It slides along the surface it rests on' : undefined}
            >
              {name}
            </span>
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
    </EditSection>
  );
}

/**
 * The colour and numbers of one material or light, chosen from a list: a light
 * cannot be clicked, and an object can be drawn with several materials.
 */
function LookSection({
  title,
  caption,
  list,
  three,
  chosen,
  onChoose,
  labelAction,
  children,
  bare = false,
}: {
  title: string;
  caption: string;
  list: LookTarget[];
  three: ThreeObjectApi;
  /** The one shown, when something outside the section picks it too. */
  chosen?: LookTarget | null;
  onChoose?: (uuid: string) => void;
  /** A control at the right end of the caption above the list. */
  labelAction?: ReactNode;
  /** More rows for the chosen one, after its colour and numbers. */
  children?: ReactNode;
  /** The list is chosen from somewhere else, so the section only names the chosen one. */
  bare?: boolean;
}) {
  const [own, setOwn] = useState('');
  const target =
    chosen ?? list.find((t) => t.object.uuid === own) ?? list.find((t) => t.sourceFile) ?? list[0];
  if (!target) return null;
  const look = three.lookOf(target);
  const fields = LOOK_FIELDS.map((field) => {
    const value = look[field.key];
    if (value === undefined) return null;
    if (!('max' in field)) {
      return (
        <ColorField
          key={field.key}
          label={field.label}
          value={String(value)}
          onChange={(v) => {
            if (/^#[0-9a-f]{6}$/i.test(v)) three.setLook(target, { [field.key]: v.toLowerCase() });
          }}
        />
      );
    }
    return (
      <PropertyField
        key={field.key}
        property={field.key}
        label={field.label}
        value={String(value)}
        onChange={(v) => {
          const next = Number(v);
          if (v.trim() === '' || !Number.isFinite(next)) return;
          const within = Math.min(field.max, Math.max(0, next));
          three.setLook(target, { [field.key]: Number(within.toFixed(3)) });
        }}
      />
    );
  });
  const first = (_: unknown, i: number) => ['color', 'opacity', 'intensity'].includes(LOOK_FIELDS[i].key);
  const folded = fields.filter((node, i) => node && !first(node, i));
  return (
    <EditSection
      title={title}
      active
      headerAction={
        !target.sourceFile ? (
          <span
            className="pa-edit-meta-badge"
            title="Not written in JSX: Apply copies these changes for your agent"
          >
            copy only
          </span>
        ) : undefined
      }
    >
      <div className="pa-field-grid">
        <div className="pa-field-stack pa-field-wide">
          <div className="pa-field-label-row">
            <span className="pa-edit-field-label">{bare ? target.label : caption}</span>
            {labelAction}
          </div>
          {bare ? null : (
            <select
              className="pa-select"
              aria-label={caption}
              value={target.object.uuid}
              onChange={(e) => (onChoose ?? setOwn)(e.target.value)}
            >
              {list.map((t) => (
                <option key={t.object.uuid} value={t.object.uuid}>
                  {t.label}
                </option>
              ))}
            </select>
          )}
        </div>
        {fields.filter(first)}
        {look.roughness !== undefined && look.metalness !== undefined ? (
          <div className="pa-field-stack pa-field-wide">
            <span className="pa-edit-field-label">Finish</span>
            <SegmentedControl
              ariaLabel="Finish"
              value={
                FINISHES.find(
                  (f) => f.roughness === look.roughness && f.metalness === look.metalness
                )?.value
              }
              options={FINISHES.map(({ value, title, mark }) => ({
                value,
                title,
                content: (
                  <svg
                    className="pa-segmented-icon"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.3"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <circle cx="8" cy="8" r="5.5" />
                    {mark ? <path d={mark} /> : null}
                  </svg>
                ),
              }))}
              onChange={(value) => {
                const { roughness, metalness } = FINISHES.find((f) => f.value === value)!;
                three.setLook(target, { roughness, metalness });
              }}
            />
          </div>
        ) : null}
        {children}
        {folded.length > 0 ? <More>{folded}</More> : null}
      </div>
    </EditSection>
  );
}

/** Rows that are used less, folded away until asked for. */
function More({ children }: { children: ReactNode }) {
  return (
    <details className="pa-targeting-advanced pa-field-wide">
      <summary>More</summary>
      <div className="pa-targeting-advanced-body pa-field-grid">{children}</div>
    </details>
  );
}

function IconPower() {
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
      <path d="M8 2.5v5M4.6 4.6a4.8 4.8 0 1 0 6.8 0" />
    </svg>
  );
}

function IconIsolate() {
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
      <path d="M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3" />
      <circle cx="8" cy="8" r="2" />
    </svg>
  );
}

/**
 * One press sets every light of the scene. The main light is the first that
 * shines from a place (a directional or spot light if there is one), the back
 * light the next, and the rest fill in: they only get stronger or weaker.
 */
function LightSetups({ three }: { three: ThreeObjectApi }) {
  const { picked, targets } = three;
  const lights = targets?.lights ?? [];
  const placed = lights.filter(
    (light) => three.lookOf(light).position && light.object.type !== 'HemisphereLight'
  );
  const main = placed.find((light) => /Directional|Spot/.test(light.object.type)) ?? placed[0];
  if (!picked || !main) return null;
  const back = placed.find((light) => light !== main);
  const part = (light: LookTarget, toward: Triple | null, power: number) => {
    const base = three.baseLookOf(light);
    const position = three.lookOf(light).position;
    return [
      light,
      {
        ...(base.intensity === undefined ? null : { intensity: Number((base.intensity * power).toFixed(2)) }),
        ...(toward && position
          ? { position: lightPositionToward(picked, light.object, position, toward) }
          : null),
      },
    ] as [LookTarget, Omit<Look, 'transparent'>];
  };
  return (
    <div className="pa-field-stack pa-field-wide">
      <span className="pa-edit-field-label">Setup</span>
      <SegmentedControl
        ariaLabel="Light setup"
        options={SETUPS.map(({ value, title }) => ({ value, title, content: value }))}
        onChange={(value) => {
          const setup = SETUPS.find((s) => s.value === value)!;
          three.setLooks(
            lights.map((light) =>
              light === main
                ? part(light, setup.main, setup.power.main)
                : light === back
                  ? part(light, setup.back, setup.power.back)
                  : part(light, null, setup.power.fill)
            )
          );
        }}
      />
    </div>
  );
}

/**
 * The sky over the picked object, seen from above, with a light wherever it
 * shines from: the middle is overhead, the rim is level with the object, the
 * dotted band outside it is below, the camera is down and the shaded half is
 * behind. A drag changes a light's angle and height and keeps it as far away
 * as it is; a press on an empty spot takes the chosen light there. Shift snaps
 * to 15 degrees and the arrow keys move a focused light by 5. The object is
 * drawn as wide and deep as it is, with its front marked, and each light
 * throws a beam as strong as it is. A hemisphere light has a direction and no
 * place, so it is left off.
 */
function LightMap({ three }: { three: ThreeObjectApi }) {
  const { picked, targets, light: chosen } = three;
  const [reading, setReading] = useState('');
  const drag = useRef<{ light: LookTarget; x: number; y: number; moved: boolean; again: boolean } | null>(null);
  if (!picked) return null;
  const placed = (targets?.lights ?? []).flatMap((light) => {
    const look = three.lookOf(light);
    if (!look.position || light.object.type === 'HemisphereLight') return [];
    const { around, up } = readAim(picked, light.object, look.position);
    const out = MAP_REACH * (1 - Math.max(-MAP_BELOW, up) / 90);
    const at = { x: Math.sin(around / DEG) * out, y: Math.cos(around / DEG) * out };
    return [{ light, look, position: look.position, at }];
  });
  if (placed.length === 0) return null;
  const strongest = Math.max(...placed.map(({ look }) => look.intensity ?? 0), 0.001);
  const aim = (light: LookTarget, position: Triple, around: number, up: number, step?: 'start' | 'move') => {
    const within = Math.min(90, Math.max(-MAP_BELOW, up));
    const { distance } = readAim(picked, light.object, position);
    three.setLook(light, { position: aimPosition(picked, light.object, { around, up: within, distance }) }, step);
    return `${Math.round(around)}° · ${Math.round(within)}° up`;
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const position = d && three.lookOf(d.light).position;
    if (!d || !position) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left - box.width / 2;
    const y = e.clientY - box.top - box.height / 2;
    const snap = (degrees: number) => (e.shiftKey ? Math.round(degrees / 15) * 15 : degrees);
    const step = d.moved ? 'move' : 'start';
    d.moved = true;
    setReading(
      aim(d.light, position, snap(Math.atan2(x, y) * DEG), snap(90 * (1 - Math.hypot(x, y) / MAP_REACH)), step)
    );
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    setReading('');
    if (!d?.again || d.moved) return;
    const here = placed.find((p) => p.light === d.light)?.at;
    const stack = placed.filter((p) => here && Math.hypot(p.at.x - here.x, p.at.y - here.y) < 12);
    const next = stack[(stack.findIndex((p) => p.light === d.light) + 1) % stack.length];
    if (next) three.setLightId(next.light.object.uuid);
  };
  const foot = objectFootprint(picked) ?? { width: 1, depth: 1 };
  const fit = 26 / Math.max(foot.width, foot.depth);
  const wide = Math.max(8, foot.width * fit);
  const deep = Math.max(8, foot.depth * fit);
  return (
    <div className="pa-field-stack pa-field-wide">
      <span className="pa-edit-field-label">Direction</span>
      <div
        className="pa-input pa-three-map"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const id = (e.target as Element).closest<HTMLElement>('[data-light]')?.dataset.light;
          const light = id ? placed.find((p) => p.light.object.uuid === id)?.light : chosen;
          if (!light || !three.lookOf(light).position) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          three.setLightId(light.object.uuid);
          drag.current = { light, x: e.clientX, y: e.clientY, moved: false, again: Boolean(id) && light === chosen };
          if (!id) move(e);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3)) return;
          move(e);
        }}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <svg className="pa-three-map-ground" aria-hidden="true">
          <svg x="50%" y="50%" overflow="visible">
            <path className="pa-three-map-shade" d={`M${-MAP_REACH} 0A${MAP_REACH} ${MAP_REACH} 0 0 1 ${MAP_REACH} 0Z`} />
            <circle r={MAP_REACH * (1 + MAP_BELOW / 90)} strokeDasharray="1 4" />
            <circle r={MAP_REACH} />
            <circle r={(MAP_REACH * 2) / 3} strokeDasharray="2 3" />
            <circle r={MAP_REACH / 3} strokeDasharray="2 3" />
            {placed.map(({ light, look, at }) => {
              const length = Math.hypot(at.x, at.y);
              return isDark(look) || length < 12 ? null : (
                <path
                  key={light.object.uuid}
                  className="pa-three-map-shade"
                  style={{ opacity: 0.06 + 0.2 * ((look.intensity ?? 0) / strongest) }}
                  transform={`rotate(${Math.atan2(at.y, at.x) * DEG})`}
                  d={`M0 0L${length} -7L${length} 7Z`}
                />
              );
            })}
            <g transform={`rotate(${-frontOnMap(picked)})`}>
              <rect className="pa-three-map-object" x={-wide / 2} y={-deep / 2} width={wide} height={deep} rx="2" />
              <path className="pa-three-map-front" d={`M${-wide / 2 + 3} ${deep / 2}H${wide / 2 - 3}`} />
            </g>
          </svg>
        </svg>
        <span className="pa-three-map-label pa-three-map-label--top">back</span>
        <span className="pa-three-map-label pa-three-map-label--bottom">front</span>
        {reading ? <span className="pa-three-map-label pa-three-map-reading">{reading}</span> : null}
        {placed.map(({ light, look, position, at }) => (
          <button
            key={light.object.uuid}
            type="button"
            className="pa-three-map-light"
            data-light={light.object.uuid}
            data-off={isDark(look)}
            aria-label={`Light ${light.label} on the map`}
            aria-pressed={light === chosen}
            style={{ left: `calc(50% + ${at.x}px)`, top: `calc(50% + ${at.y}px)` }}
            onClick={(e) => {
              if (e.detail === 0) three.setLightId(light.object.uuid);
            }}
            onKeyDown={(e) => {
              const turn = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
              if (!turn) return;
              e.preventDefault();
              const { around, up } = readAim(picked, light.object, position);
              const by = e.shiftKey ? 15 : 5;
              three.setLightId(light.object.uuid);
              aim(light, position, around + turn[0] * by, up + turn[1] * by);
            }}
          >
            <LightMark light={light} color={look.color} />
            <span className="pa-three-map-name">{lightName(light)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The chosen light's angle around what it lights, its height above it and its level distance from it. */
function LightPosition({ three, light }: { three: ThreeObjectApi; light: LookTarget }) {
  const { picked } = three;
  const position = three.lookOf(light).position;
  if (!picked || !position || light.object.type === 'HemisphereLight') return null;
  const centre = lightCentre(picked, light.object);
  const orbit = readOrbit(centre, position);
  return (
    <div className="pa-three-cells pa-three-cells--plain pa-field-wide">
      {ORBIT.map(({ key, name, mark, step, unit }) => (
        <div key={key} className="pa-field-stack">
          <span className="pa-edit-field-label">{name}</span>
          <NumberCell
            axis={mark}
            label={`Light ${name.toLowerCase()}`}
            value={key === 'angle' ? Math.round(orbit[key]) : orbit[key]}
            step={step}
            unit={unit}
            snaps={false}
            knobbed={false}
            onChange={(v) =>
              three.setLook(light, {
                position: orbitPosition(centre, {
                  ...orbit,
                  [key]: key === 'distance' ? Math.max(0, v) : v,
                }),
              })
            }
            onActive={() => {}}
          />
        </div>
      ))}
    </div>
  );
}

/** The picked object's materials and the lights of its scene, under the Transform section. */
export function LookSections({ three }: { three: ThreeObjectApi }) {
  const { light, isolated, view } = three;
  if (view === 'material') {
    return (
      <LookSection
        key={three.targets?.materials[0]?.object.uuid}
        title="Material"
        caption="Material"
        list={three.targets?.materials ?? []}
        three={three}
      />
    );
  }
  return (
    <LookSection
      bare
      title="Lights"
      caption="Light"
      list={three.targets?.lights ?? []}
      three={three}
      chosen={light}
      onChoose={three.setLightId}
      labelAction={
        <span className="pa-three-light-actions">
          {light ? (
            <button
              type="button"
              className="pa-edit-section-action"
              aria-label="Light on"
              aria-pressed={three.lookOf(light).visible !== false}
              title={three.lookOf(light).visible === false ? 'This light is off' : 'This light is on'}
              onClick={() =>
                three.setLook(light, { visible: three.lookOf(light).visible === false })
              }
            >
              <IconPower />
            </button>
          ) : null}
          <button
            type="button"
            className="pa-edit-section-action"
            aria-label="Show only this light"
            aria-pressed={isolated}
            title={isolated ? 'Showing only this light' : 'Show only this light'}
            onClick={() => three.setIsolated(!isolated)}
          >
            <IconIsolate />
          </button>
        </span>
      }
    >
      <LightSetups three={three} />
      <LightMap three={three} />
      {light ? <LightPosition three={three} light={light} /> : null}
    </LookSection>
  );
}

/**
 * The picked 3D object's panel: its transform, its material or the scene's
 * lights, one at a time. A press on a light on the canvas brings the lights.
 */
export function ThreeSections({ three }: { three: ThreeObjectApi }) {
  const { view, picked } = three;
  return (
    <div className="pa-three-sections">
      {picked ? (
        <section className="pa-edit-section">
          <div className="pa-edit-section-body">
            <SegmentedControl
              ariaLabel="Part"
              value={view}
              options={[
                { value: 'object', title: 'Object', content: 'Object' },
                { value: 'material', title: 'Material', content: 'Material' },
                { value: 'lights', title: 'Lights', content: 'Lights' },
              ]}
              onChange={three.setView}
            />
          </div>
        </section>
      ) : null}
      {picked && view !== 'object' ? <LookSections three={three} /> : <TransformSection three={three} />}
    </div>
  );
}

/** The light's mark in its own colour, then its name and how strong it is. */
function LightMark({ light, color }: { light: LookTarget; color?: string }) {
  return (
    <svg
      className="pa-three-light-mark"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ color }}
      aria-hidden="true"
    >
      <path d={LIGHT_MARKS[light.object.type] ?? LIGHT_MARKS.DirectionalLight} />
    </svg>
  );
}

/**
 * The light's name and how strong it is. The number is dragged sideways to
 * change the strength, without going to the panel.
 */
function LightName({ three, light }: { three: ThreeObjectApi; light: LookTarget }) {
  const { intensity } = three.lookOf(light);
  const drag = useRef<{ x: number; start: number; moved: boolean } | null>(null);
  const end = () => {
    drag.current = null;
  };
  return (
    <>
      {lightName(light)}
      {intensity === undefined ? null : (
        <span
          className="pa-three-light-power"
          title="Drag to change the strength"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, start: intensity, moved: false };
            three.setLightId(light.object.uuid);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            e.stopPropagation();
            const steps = Math.round((e.clientX - d.x) / PIXELS_PER_STEP);
            if (!d.moved && steps === 0) return;
            three.setLook(
              light,
              { intensity: Math.max(0, Number((d.start + steps * 0.1).toFixed(2))) },
              d.moved ? 'move' : 'start'
            );
            d.moved = true;
          }}
          onPointerUp={end}
          onPointerCancel={end}
        >
          {tidy(intensity)}
        </span>
      )}
    </>
  );
}

/**
 * A handle for every light that has a direction, on a ball around the picked
 * object at the side the light comes from, with its name on the outer side. A press
 * chooses the light, a click on the chosen light's mark switches it off or on, and a drag
 * moves it around the object at the same distance. To keep the object in
 * view, only the chosen light shows its line and its name, and only while the
 * panel shows the lights; the others show a name under the pointer, and the
 * ball is drawn while a handle is under the pointer or being dragged.
 * Dragging out past the rim and back in takes it round to the other side. A
 * name that would cover another on the same side is moved down. The chosen
 * handle is drawn over the others; where handles sit on one spot, pressing it
 * again chooses the next one there in place of switching it off. A light with
 * no direction waits in the canvas's corner, to be chosen only.
 */
function LightTags({ three }: { three: ThreeObjectApi }) {
  const { picked, box, targets } = three;
  const chosen = three.view === 'lights' ? three.light : null;
  const drag = useRef<{ x: number; y: number; behind: boolean; outside: boolean; moved: boolean; onMark: boolean } | null>(null);
  const [near, setNear] = useState(false);
  if (!picked || !box) return null;
  const switchLight = (light: LookTarget) =>
    three.setLook(light, { visible: three.lookOf(light).visible === false });
  const ball = lightBall(picked, box);
  const lights = (targets?.lights ?? []).map((light) => ({ light, look: three.lookOf(light) }));
  const tags = lights.flatMap(({ light, look }) => {
    const at = look.position && lightMarker(picked, box, light.object, look.position);
    return at ? [{ light, look, position: look.position as Triple, at }] : [];
  });
  const still = lights.filter(({ light }) => !tags.some((tag) => tag.light === light));
  const placed: Array<{ left: boolean; x: number; y: number }> = [];
  const shifts = tags.map(({ at }) => {
    const left = at.x < ball.centre.x;
    let y = at.y;
    for (const other of placed) {
      if (other.left === left && Math.abs(other.x - at.x) < 150 && Math.abs(other.y - y) < 28) {
        y = other.y + 28;
      }
    }
    placed.push({ left, x: at.x, y });
    return y - at.y;
  });
  const corner = picked.canvas.getBoundingClientRect();
  return (
    <>
      <svg className="pa-three-outline pa-three-beams" aria-hidden="true">
        {near && tags.length > 0 ? <circle cx={ball.centre.x} cy={ball.centre.y} r={ball.radius} /> : null}
        {tags.map(({ light, at }) =>
          light === chosen ? (
            <path
              key={light.object.uuid}
              className={at.behind ? 'pa-three-edge--back' : undefined}
              d={`M${ball.centre.x} ${ball.centre.y}L${at.x} ${at.y}`}
            />
          ) : null
        )}
      </svg>
      {still.map(({ light, look }, i) => (
        <button
          key={light.object.uuid}
          type="button"
          className="pa-three-light pa-three-light--still"
          aria-label={`Light ${light.label}`}
          aria-pressed={light === chosen}
          data-off={isDark(look)}
          title="A light with no direction: it has no place to move to. Click its mark again to switch it off or on"
          style={{ left: corner.left + 10, top: Math.max(corner.top, 0) + 24 + i * 32 }}
          onClick={(e) => {
            if (light === chosen && (e.target as Element).closest('.pa-three-light-mark')) switchLight(light);
            three.setLightId(light.object.uuid);
          }}
        >
          <LightMark light={light} color={look.color} />
          <LightName three={three} light={light} />
        </button>
      ))}
      {tags.map(({ light, look, position, at }, i) => (
        <button
          key={light.object.uuid}
          type="button"
          className="pa-three-light"
          aria-label={`Light ${light.label}`}
          aria-pressed={light === chosen}
          data-behind={at.behind}
          data-off={isDark(look)}
          data-side={at.x < ball.centre.x ? 'left' : 'right'}
          title="Drag to move the light around the object. Click it again to switch it off or on, or to reach a light under it"
          style={{ left: at.x, top: at.y }}
          onPointerEnter={() => setNear(true)}
          onPointerLeave={() => {
            if (!drag.current) setNear(false);
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = {
              x: e.clientX,
              y: e.clientY,
              behind: at.behind,
              outside: false,
              moved: false,
              onMark: light === chosen && !(e.target as Element).closest('.pa-three-light-tag'),
            };
            three.setLightId(light.object.uuid);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return;
            const outside =
              Math.hypot(e.clientX - ball.centre.x, e.clientY - ball.centre.y) > ball.radius;
            if (d.outside && !outside) d.behind = !d.behind;
            d.outside = outside;
            three.setLook(
              light,
              {
                position: lightPositionAt(
                  picked,
                  box,
                  light.object,
                  position,
                  { x: e.clientX, y: e.clientY },
                  d.behind
                ),
              },
              d.moved ? 'move' : 'start'
            );
            d.moved = true;
          }}
          onPointerUp={(e) => {
            if (drag.current?.onMark && !drag.current.moved) {
              const stack = tags.filter((tag) => Math.hypot(tag.at.x - at.x, tag.at.y - at.y) < 14);
              const next = stack[(stack.findIndex((tag) => tag.light === light) + 1) % stack.length];
              if (next.light === light) switchLight(light);
              else three.setLightId(next.light.object.uuid);
            }
            drag.current = null;
            setNear(e.currentTarget.matches(':hover'));
          }}
          onPointerCancel={() => {
            drag.current = null;
            setNear(false);
          }}
        >
          <LightMark light={light} color={look.color} />
          <span className="pa-three-light-tag" style={{ marginTop: shifts[i] }}>
            <LightName three={three} light={light} />
          </span>
        </button>
      ))}
    </>
  );
}

interface AxisArrow {
  neck: Point;
  tip: Point;
  head: string;
}

/**
 * The object's three axes as arrows from its middle, the way 3D tools draw
 * the handles that move along them. Every arrow is as long as the others
 * whatever the object's shape, so a thin object still shows all three; only
 * the lean toward or away from the camera shortens one, down to a stub. Null
 * for an axis seen almost end on, which a drag on screen cannot follow.
 */
function axisArrows(
  axes: Array<[Point, Point]>,
  size: { width: number; height: number; depth: number } | null
): Array<AxisArrow | null> {
  const half = size ? [size.width / 2, size.height / 2, size.depth / 2] : [1, 1, 1];
  const drawn = axes.map(([from, to]) => Math.hypot(to.x - from.x, to.y - from.y));
  const perUnit = drawn.map((length, i) => (half[i] > 0 ? length / half[i] : 0));
  const most = Math.max(...perUnit);
  return axes.map(([from, to], i) => {
    const lean = most > 0 ? perUnit[i] / most : 0;
    if (lean < 0.15 || drawn[i] < 0.5) return null;
    const reach = Math.max(26, ARROW_REACH * lean);
    const ux = (to.x - from.x) / drawn[i];
    const uy = (to.y - from.y) / drawn[i];
    const neck = { x: from.x + ux * (reach - 12), y: from.y + uy * (reach - 12) };
    const tip = { x: from.x + ux * reach, y: from.y + uy * reach };
    return {
      neck,
      tip,
      head: `${tip.x},${tip.y} ${neck.x - uy * 5},${neck.y + ux * 5} ${neck.x + uy * 5},${neck.y - ux * 5}`,
    };
  });
}

function BoxEdges({
  corners,
  hover = false,
  activeAxis = null,
  arrows = [],
}: {
  corners: Point[];
  hover?: boolean;
  activeAxis?: number | null;
  arrows?: Array<AxisArrow | null>;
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
        : axes.map(([from], i) => {
            const arrow = arrows[i];
            return arrow ? (
              <g
                key={AXES[i]}
                className={`pa-three-axis--${AXES[i]}`}
                data-active={activeAxis === null ? undefined : activeAxis === i}
              >
                <path d={path([[from, arrow.neck]])} />
                <polygon points={arrow.head} />
              </g>
            ) : null;
          })}
    </svg>
  );
}

/**
 * The box that follows the pointer, and the picked object's box with its name,
 * its own X, Y and Z axes in red, green and blue as arrows that move it along
 * them, and its scale handles.
 */
export function ThreeObjectOutline({ three }: { three: ThreeObjectApi }) {
  const { hover, box, picked, activeAxis, resizeHandleProps, moveHandleProps } = three;
  const calm = three.view !== 'object';
  const outline = box && !calm ? boxOutline(box) : null;
  const handles = outline?.handles ?? [];
  const arrows = outline && picked ? axisArrows(outline.axes, objectFootprint(picked)) : [];
  const middle = {
    x: handles.reduce((sum, p) => sum + p.x, 0) / 4,
    y: handles.reduce((sum, p) => sum + p.y, 0) / 4,
  };
  return (
    <>
      {hover ? <BoxEdges corners={hover.box} hover /> : null}
      {box ? <BoxEdges corners={box} activeAxis={activeAxis} hover={calm} arrows={arrows} /> : null}
      <LightTags three={three} />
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
          title="Drag to scale"
          style={{
            left: x,
            top: y,
            cursor: x < middle.x === y < middle.y ? 'nwse-resize' : 'nesw-resize',
          }}
          {...resizeHandleProps}
        />
      ))}
      {arrows.map((arrow, i) =>
        arrow ? (
          <button
            key={AXES[i]}
            type="button"
            tabIndex={-1}
            className="pa-three-arrow"
            aria-label={`Move along ${AXES[i].toUpperCase()}`}
            title={`Drag to move along ${AXES[i].toUpperCase()}`}
            style={{ left: (arrow.neck.x + arrow.tip.x) / 2, top: (arrow.neck.y + arrow.tip.y) / 2 }}
            {...moveHandleProps(i)}
          />
        ) : null
      )}
    </>
  );
}
