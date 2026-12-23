import { useEffect, useRef, useState } from 'react';
import type { AnnotationEntry } from '@pixelagent/shared';
import { getCssSelector, getElementDisplayLabel } from '@pixelagent/shared';
import { ElementOverlay } from '../annotate/ElementOverlay';
import { SegmentedControl, type SegmentOption } from '../edit/SegmentedControl';
import { GlassButton, GlassPanel } from '../glass';
import { useDraggable } from '../hooks/useDraggable';
import { detectOverflow, newFindings, type OverflowFinding, type OverflowKind } from './detectOverflow';
import { reapplyText, restoreText, stressText, type StressedNode } from './stressText';

type StressStep = 'original' | 'plus40' | 'double';

const STEP_RATIO: Record<StressStep, number> = { original: 1, plus40: 1.4, double: 2 };
const STEP_LABEL: Record<StressStep, string> = { original: 'Original', plus40: '+40%', double: '×2' };

const STEP_OPTIONS: SegmentOption<StressStep>[] = (
  ['original', 'plus40', 'double'] as const
).map((value) => ({
  value,
  title: STEP_LABEL[value],
  content: <span className="pa-segmented-type">{STEP_LABEL[value]}</span>,
}));

const KIND_LABEL: Record<OverflowKind, string> = {
  clipped: 'Text clipped',
  spill: 'Text spills out of its box',
  'page-scroll': 'Page scrolls sideways',
};

const KIND_NOTE: Record<OverflowKind, string> = {
  clipped: 'Text is clipped',
  spill: 'Text overflows',
  'page-scroll': 'Page scrolls sideways',
};

/** Same element, problem and step count as one note even if the size differs. */
const withoutSize = (note: string) => note.replace(/ by \d+px/, '');

interface StressPanelProps {
  annotations: AnnotationEntry[];
  onAddNote: (element: Element, note: string) => void;
}

export function StressPanel({ annotations, onAddNote }: StressPanelProps) {
  const [step, setStep] = useState<StressStep>('original');
  const [findings, setFindings] = useState<OverflowFinding[]>([]);
  const [hovered, setHovered] = useState<Element | null>(null);
  const [pinned, setPinned] = useState<Element | null>(null);
  const recordsRef = useRef<StressedNode[]>([]);

  const { elementRef, isDragging, style, dragHandleProps } = useDraggable({
    computeDefaultPosition: (rect) => ({
      x: window.innerWidth - rect.width - 16,
      y: 16,
    }),
  });

  useEffect(() => {
    setHovered(null);
    setPinned(null);
    if (step === 'original') {
      setFindings([]);
      return;
    }
    const baseline = detectOverflow(document.body);
    const records = stressText(document.body, STEP_RATIO[step]);
    recordsRef.current = records;
    setFindings(newFindings(detectOverflow(document.body), baseline));
    return () => {
      restoreText(records);
      recordsRef.current = [];
    };
  }, [step]);

  const noteFor = (finding: OverflowFinding) =>
    `${KIND_NOTE[finding.kind]} by ${finding.px}px at ${STEP_LABEL[step]} length` +
    (finding.scrollsPage ? ', and the page scrolls sideways' : '');

  const isAdded = (finding: OverflowFinding) => {
    const selector = getCssSelector(finding.element);
    const note = withoutSize(noteFor(finding));
    return annotations.some((a) => a.selector === selector && withoutSize(a.note) === note);
  };

  /** The note describes the page as shipped, so read the element unstressed. */
  const addNote = (finding: OverflowFinding) => {
    restoreText(recordsRef.current);
    onAddNote(finding.element, noteFor(finding));
    reapplyText(recordsRef.current);
  };

  return (
    <>
      <ElementOverlay element={hovered ?? pinned} selected={null} />
      <div
        ref={elementRef}
        className={`pa-session-panel-float ${isDragging ? 'pa-session-panel-float--dragging' : ''}`}
        style={style}
      >
        <GlassPanel variant="sheet" side="right">
          <div className="pa-session-header">
            <div className="pa-session-header-main">
              <button
                type="button"
                className="pa-session-drag"
                aria-label="Drag stress panel"
                title="Drag to move"
                {...dragHandleProps}
              >
                <span className="pa-session-grip" aria-hidden="true">
                  <span /><span /><span /><span /><span /><span />
                </span>
              </button>
              <h3 className="pa-session-title">Text length</h3>
            </div>
            <p className="pa-session-subtitle">Repeats each text’s own words to find overflow</p>
          </div>

          <div className="pa-stress-steps">
            <SegmentedControl
              options={STEP_OPTIONS}
              value={step}
              ariaLabel="Text length"
              onChange={setStep}
            />
          </div>

          <ul className="pa-session-list" aria-label="Overflow findings">
            {findings.length === 0 && (
              <li className="pa-session-empty">
                {step === 'original'
                  ? 'Pick a length to stretch the page text and list what breaks.'
                  : `Nothing new overflows at ${STEP_LABEL[step]}.`}
              </li>
            )}
            {findings.map((finding, index) => {
              const added = isAdded(finding);
              return (
              <li
                key={index}
                className={
                  (hovered ?? pinned) === finding.element
                    ? 'pa-session-item pa-session-item--active'
                    : 'pa-session-item'
                }
                onMouseEnter={() => setHovered(finding.element)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(finding.element)}
                onBlur={() => setHovered(null)}
                onClick={() => {
                  setPinned(finding.element);
                  finding.element.scrollIntoView({ block: 'nearest' });
                }}
              >
                <div className="pa-session-content">
                  <span className="pa-session-target">
                    {finding.kind === 'page-scroll' ? 'Page' : getElementDisplayLabel(finding.element)}
                  </span>
                  <p className="pa-session-note">{KIND_LABEL[finding.kind]}</p>
                  <p className="pa-session-meta-line">
                    {finding.scrollsPage
                      ? `by ${finding.px}px · makes the page scroll sideways`
                      : `by ${finding.px}px`}
                  </p>
                </div>
                <div className="pa-session-item-actions">
                  <GlassButton
                    variant="glass-primary"
                    className="pa-glass-btn--sm"
                    disabled={added}
                    onClick={() => addNote(finding)}
                  >
                    {added ? 'Added' : 'Add note'}
                  </GlassButton>
                </div>
              </li>
              );
            })}
          </ul>
        </GlassPanel>
      </div>
    </>
  );
}
