import { useEffect, useRef, useState } from 'react';
import type { ElementState, TargetScope } from '@pixelagent/shared';
import { getPreviewTargets, readStateRuleDeclarations } from '@pixelagent/shared';
import { EditSection } from './EditSection';
import { PropertyField } from './PropertyField';
import { SegmentedControl } from './SegmentedControl';
import {
  EASING_PRESETS,
  readMotionRows,
  withRowValue,
  type MotionField,
  type MotionRow,
} from './motion';

const SPEEDS = ['1', '0.25', '0.1'] as const;
type Speed = (typeof SPEEDS)[number];

const PREVIEW_STATES = ['hover', 'focus', 'active'] as const;

/** Batches of inline style writes within the watch window that mark an element as animated from script. */
const JS_DRIVEN_WRITES = 8;
const JS_DRIVEN_WATCH_MS = 400;

interface MotionSectionProps {
  selectedElement: Element;
  values: Record<string, string>;
  onChange: (changes: Record<string, string>) => void;
  targetScope: TargetScope;
  elementState: ElementState;
  onElementStateChange: (state: ElementState) => void;
}

export function MotionSection({
  selectedElement,
  values,
  onChange,
  targetScope,
  elementState,
  onElementStateChange,
}: MotionSectionProps) {
  const rows = readMotionRows(values);
  const [speed, setSpeed] = useState<Speed>('1');
  const [jsDriven, setJsDriven] = useState(false);
  const returnTo = useRef<ElementState | null>(null);

  const running = () =>
    getPreviewTargets(selectedElement, targetScope).flatMap((el) => el.getAnimations());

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
      for (const a of transitions) a.playbackRate = Number(speed);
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
      for (const a of running()) a.playbackRate = 1;
      if (returnTo.current !== null) onElementStateChange(returnTo.current);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedElement]
  );

  const changeSpeed = (next: Speed) => {
    setSpeed(next);
    for (const a of running()) a.playbackRate = Number(next);
  };

  const replay = () => {
    for (const a of running()) {
      if (!(a instanceof CSSAnimation)) continue;
      a.playbackRate = Number(speed);
      a.currentTime = 0;
      a.play();
    }
    if (!rows.some((row) => row.kind === 'transition') || returnTo.current !== null) return;
    returnTo.current = elementState;
    const state =
      PREVIEW_STATES.find(
        (s) => Object.keys(readStateRuleDeclarations(selectedElement, s)).length > 0
      ) ?? 'hover';
    onElementStateChange(elementState === 'normal' ? state : 'normal');
  };

  const set = (row: MotionRow, field: MotionField, value: string) =>
    onChange({ [`${row.kind}-${field}`]: withRowValue(values, row.kind, row.index, field, value) });

  return (
    <EditSection
      title="Motion"
      active
      headerAction={
        rows.length > 0 ? (
          <button type="button" className="pa-motion-replay" onClick={replay}>
            Replay
          </button>
        ) : null
      }
    >
      {jsDriven ? (
        <p className="pa-edit-inline-hint">
          This animation is driven by JavaScript and cannot be edited here.
        </p>
      ) : null}
      {rows.length === 0 && !jsDriven ? (
        <p className="pa-edit-inline-hint">No CSS transition or animation on this element.</p>
      ) : null}
      {rows.length > 0 ? (
        <div className="pa-prop-row pa-prop-row--compact">
          <span className="pa-edit-field-label">Speed</span>
          <SegmentedControl<Speed>
            ariaLabel="Preview speed"
            value={speed}
            onChange={changeSpeed}
            options={SPEEDS.map((s) => ({ value: s, title: `${s}× speed`, content: `${s}×` }))}
          />
        </div>
      ) : null}
      {rows.map((row) => (
        <div key={`${row.kind}-${row.index}`} className="pa-motion-row">
          <p className="pa-edit-inline-hint">
            {row.kind} · {row.name}
          </p>
          <PropertyField
            compact
            property={`${row.kind}-duration`}
            label="Duration"
            value={row.duration}
            onChange={(v) => set(row, 'duration', v)}
          />
          <PropertyField
            compact
            property={`${row.kind}-delay`}
            label="Delay"
            value={row.delay}
            onChange={(v) => set(row, 'delay', v)}
          />
          <label className="pa-prop-row pa-prop-row--compact">
            <span className="pa-edit-field-label">Easing</span>
            <select
              className="pa-select"
              value={row.easing}
              onChange={(e) => set(row, 'timing-function', e.target.value)}
            >
              {(EASING_PRESETS.includes(row.easing)
                ? EASING_PRESETS
                : [...EASING_PRESETS, row.easing]
              ).map((easing) => (
                <option key={easing} value={easing}>
                  {easing}
                </option>
              ))}
            </select>
          </label>
        </div>
      ))}
    </EditSection>
  );
}
