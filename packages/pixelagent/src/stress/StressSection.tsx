import { useEffect, useMemo, useRef, useState } from 'react';
import type { AnnotationEntry } from '@pixelagent/shared';
import { getCssSelector } from '@pixelagent/shared';
import { isPixelAgentElement, pickElementAt } from '../annotate/pickElement';
import { FindingList, type FindingRow } from '../check/FindingList';
import { IconLayout, IconPageScroll, IconTypography } from '../edit/EditActionIcons';
import { SegmentedControl, type SegmentOption } from '../edit/SegmentedControl';
import { GlassButton } from '../glass';
import { INTERACT_KEY_LABEL, forwardLinkClick, useInteractKey } from '../hooks/useInteractKey';
import { ElementLabel } from '../ui/ElementLabel';
import { componentAt, nameOf, widerThan } from './componentAt';
import {
  detectOverflow,
  groupFindings,
  newFindings,
  type OverflowFinding,
  type OverflowKind,
} from './detectOverflow';
import { reapplyText, restoreText, stressText, type StressedNode } from './stressText';

type StressStep = 'original' | 'plus40' | 'double';

const STEP_RATIO: Record<StressStep, number> = { original: 1, plus40: 1.4, double: 2 };
const STEP_LABEL: Record<StressStep, string> = { original: 'Original', plus40: '+40%', double: '×2' };

const STEP_OPTIONS: SegmentOption<StressStep>[] = (
  ['original', 'plus40', 'double'] as const
).map((value) => ({
  value,
  title: STEP_LABEL[value],
  content: STEP_LABEL[value],
}));

const KIND_LABEL: Record<OverflowKind, string> = {
  clipped: 'Text clipped',
  spill: 'Text spills out',
  'page-scroll': 'Page scrolls sideways',
};

/** What overflows: the page, a run of text, or a box that lays out others. */
function Lead({ kind, element }: { kind: OverflowKind; element: Element }) {
  if (kind === 'page-scroll') return <IconPageScroll />;
  const isText = Array.from(element.children).every(
    (child) => getComputedStyle(child).display === 'inline'
  );
  return isText ? <IconTypography /> : <IconLayout />;
}

const KIND_NOTE: Record<OverflowKind, string> = {
  clipped: 'Text is clipped',
  spill: 'Text overflows',
  'page-scroll': 'Page scrolls sideways',
};

/** Same element, problem and step count as one note even if the size differs. */
const withoutSize = (note: string) => note.replace(/ by (up to )?\d+px/, '');

interface StressSectionProps {
  annotations: AnnotationEntry[];
  onAddNote: (elements: Element[], note: string) => void;
  onHighlight: (elements: Element[]) => void;
  /** The component under the pointer that a click would pick. */
  onHover: (element: Element | null) => void;
  /** The component to stretch, or null for the whole page. */
  scope: Element | null;
  onScopeChange: (scope: Element | null) => void;
  onCount: (count: number) => void;
}

export function StressSection({
  annotations,
  onAddNote,
  onHighlight,
  onHover,
  scope,
  onScopeChange,
  onCount,
}: StressSectionProps) {
  const [step, setStep] = useState<StressStep>(scope ? 'double' : 'original');
  const [{ id: runId, findings }, setRun] = useState({ id: 0, findings: [] as OverflowFinding[] });
  const setFindings = (next: OverflowFinding[]) =>
    setRun((prev) => ({ id: prev.id + 1, findings: next }));
  const recordsRef = useRef<StressedNode[]>([]);
  const interacting = useInteractKey();
  const wider = scope && widerThan(scope);

  /** Where a component was before the text around it changed, to scroll it back there. */
  const heldRef = useRef<{ element: Element; top: number } | null>(null);
  const hold = (element: Element | null) => {
    heldRef.current = element && { element, top: element.getBoundingClientRect().top };
  };
  const changeScope = (next: Element | null) => {
    hold(scope ?? next);
    onScopeChange(next);
  };

  useEffect(() => {
    if (interacting) {
      document.addEventListener('click', forwardLinkClick, true);
      return () => document.removeEventListener('click', forwardLinkClick, true);
    }
    const componentOf = (element: Element | null) => {
      if (!element || !document.body.contains(element) || element === document.body) return null;
      const found = componentAt(element);
      return widerThan(found) ? found : null;
    };
    const at = (event: MouseEvent) => componentOf(pickElementAt(event.clientX, event.clientY));
    const focus = (event: FocusEvent) => {
      if (isPixelAgentElement(event.target) || !(event.target instanceof Element)) return;
      const found = event.target.matches(':focus-visible') ? componentOf(event.target) : null;
      onHover(found !== scope ? found : null);
    };
    const move = (event: MouseEvent) => {
      if (isPixelAgentElement(event.target)) return;
      const found = at(event);
      onHover(found !== scope ? found : null);
    };
    const leave = (event: MouseEvent) => {
      if (!isPixelAgentElement(event.target) && isPixelAgentElement(event.relatedTarget)) {
        onHover(null);
      }
    };
    const click = (event: MouseEvent) => {
      if (isPixelAgentElement(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      // A click made from the keyboard carries no point, so its target stands in.
      const found =
        event.detail === 0 && event.target instanceof Element ? componentOf(event.target) : at(event);
      if (!found) return;
      onHover(null);
      hold(found);
      onScopeChange(found);
      setStep((prev) => (prev === 'original' ? 'double' : prev));
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !scope) return;
      event.preventDefault();
      changeScope(null);
      setStep('original');
    };
    document.addEventListener('keydown', key, true);
    document.addEventListener('focusin', focus, true);
    document.addEventListener('mousemove', move, true);
    document.addEventListener('mouseout', leave, true);
    document.addEventListener('click', click, true);
    return () => {
      onHover(null);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('focusin', focus, true);
      document.removeEventListener('mousemove', move, true);
      document.removeEventListener('mouseout', leave, true);
      document.removeEventListener('click', click, true);
    };
  }, [interacting, scope, onScopeChange, onHover]);

  useEffect(() => {
    if (step === 'original') {
      setFindings([]);
      return;
    }
    if (scope && !scope.isConnected) {
      onScopeChange(null);
      return;
    }
    const baseline = detectOverflow(document.body);
    const records = stressText(scope ?? document.body, STEP_RATIO[step]);
    recordsRef.current = records;
    setFindings(newFindings(detectOverflow(document.body), baseline));
    return () => {
      restoreText(records);
      recordsRef.current = [];
    };
  }, [step, scope, onScopeChange]);

  useEffect(() => {
    const held = heldRef.current;
    heldRef.current = null;
    if (!held) return;
    const moved = held.element.getBoundingClientRect().top - held.top;
    window.scrollBy({ top: moved, behavior: 'instant' });
  }, [step, scope]);

  const rows = useMemo<FindingRow[]>(
    () =>
      groupFindings(findings, nameOf).map((group) => {
        const several = group.min !== group.max;
        const note =
          `${KIND_NOTE[group.kind]} by ${several ? 'up to ' : ''}${group.max}px at ${STEP_LABEL[step]} length` +
          (group.scrollsPage ? ', and the page scrolls sideways' : '');
        const noted = new Set(
          annotations
            .filter((a) => withoutSize(a.note) === withoutSize(note))
            .flatMap((a) => a.selectors ?? [a.selector])
        );
        return {
          target: <ElementLabel label={group.name} />,
          lead: <Lead kind={group.kind} element={group.elements[0]} />,
          detail:
            `${KIND_LABEL[group.kind]} by ${several ? `${group.min}–` : ''}${group.max}px` +
            (group.scrollsPage ? ' · scrolls the page' : ''),
          elements: group.elements,
          note,
          added: group.elements.every((element) => noted.has(getCssSelector(element))),
        };
      }),
    [findings, step, annotations]
  );

  /** The note describes the page as shipped, so read the element unstressed. */
  const addNote = (row: FindingRow) => {
    restoreText(recordsRef.current);
    onAddNote(row.elements, row.note);
    reapplyText(recordsRef.current);
  };

  return (
    <>
      <div className="pa-check-band">
        <SegmentedControl
          options={STEP_OPTIONS}
          value={step}
          ariaLabel="Text length"
          onChange={(next) => {
            hold(scope);
            setStep(next);
          }}
        />
      </div>

      {(scope || step !== 'original') && (
        <div className="pa-check-band pa-check-info">
          <p role="status">
            {scope ? (
              <>
                Only <ElementLabel label={nameOf(scope)} />
              </>
            ) : (
              'Whole page. Click a component to test it alone.'
            )}
          </p>
          {wider && (
            <GlassButton
              variant="ghost"
              className="pa-glass-btn--sm"
              title={`Widen to ${nameOf(wider)}`}
              onClick={() => changeScope(wider)}
            >
              Wider
            </GlassButton>
          )}
          {scope && (
            <GlassButton
              variant="ghost"
              className="pa-glass-btn--sm"
              title="Stretch the text of the whole page again"
              onClick={() => changeScope(null)}
            >
              Whole page
            </GlassButton>
          )}
        </div>
      )}

      <FindingList
        key={runId}
        rows={rows}
        ariaLabel="Overflow findings"
        empty={
          step === 'original'
            ? (
              <>
                {scope
                  ? 'Choose a length to stretch its text and list what breaks.'
                  : 'Click a component to test it, or choose a length to stretch the whole page.'}
                <span className="pa-edit-empty-sub">
                  {scope ? (
                    <>
                      <kbd className="pa-kbd">Esc</kbd> to test the whole page again
                    </>
                  ) : (
                    <>
                      Or <kbd className="pa-kbd">Tab</kbd> to a control and press{' '}
                      <kbd className="pa-kbd">Enter</kbd>
                      <br />
                      Hold <kbd className="pa-kbd">{INTERACT_KEY_LABEL}</kbd> to click the page
                    </>
                  )}
                </span>
              </>
            )
            : `Nothing new overflows at ${STEP_LABEL[step]}.`
        }
        allClear={step !== 'original'}
        onHighlight={onHighlight}
        onCount={onCount}
        onAdd={addNote}
      />
    </>
  );
}
