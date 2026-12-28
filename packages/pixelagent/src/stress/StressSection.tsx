import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { AnnotationEntry } from '@pixelagent/shared';
import { getCssSelector, getElementDisplayLabel } from '@pixelagent/shared';
import { FindingList, type FindingRow } from '../check/FindingList';
import { IconClipped, IconPageScroll, IconSpill } from '../edit/EditActionIcons';
import { SegmentedControl, type SegmentOption } from '../edit/SegmentedControl';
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
  spill: 'Text spills out',
  'page-scroll': 'Page scrolls sideways',
};

const KIND_ICON: Record<OverflowKind, ReactElement> = {
  clipped: <IconClipped />,
  spill: <IconSpill />,
  'page-scroll': <IconPageScroll />,
};

const KIND_NOTE: Record<OverflowKind, string> = {
  clipped: 'Text is clipped',
  spill: 'Text overflows',
  'page-scroll': 'Page scrolls sideways',
};

/** Same element, problem and step count as one note even if the size differs. */
const withoutSize = (note: string) => note.replace(/ by \d+px/, '');

interface StressSectionProps {
  annotations: AnnotationEntry[];
  onAddNote: (elements: Element[], note: string) => void;
  onHighlight: (elements: Element[]) => void;
}

export function StressSection({ annotations, onAddNote, onHighlight }: StressSectionProps) {
  const [step, setStep] = useState<StressStep>('original');
  const [findings, setFindings] = useState<OverflowFinding[]>([]);
  const recordsRef = useRef<StressedNode[]>([]);

  useEffect(() => {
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

  const rows = useMemo<FindingRow[]>(
    () =>
      findings.map((finding) => {
        const selector = getCssSelector(finding.element);
        const note =
          `${KIND_NOTE[finding.kind]} by ${finding.px}px at ${STEP_LABEL[step]} length` +
          (finding.scrollsPage ? ', and the page scrolls sideways' : '');
        return {
          target: finding.kind === 'page-scroll' ? 'Page' : getElementDisplayLabel(finding.element),
          lead: KIND_ICON[finding.kind],
          detail:
            `${KIND_LABEL[finding.kind]} by ${finding.px}px` +
            (finding.scrollsPage ? ' · scrolls the page' : ''),
          elements: [finding.element],
          note,
          added: annotations.some(
            (a) => a.selector === selector && withoutSize(a.note) === withoutSize(note)
          ),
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
      <div className="pa-stress-steps">
        <SegmentedControl
          options={STEP_OPTIONS}
          value={step}
          ariaLabel="Text length"
          onChange={setStep}
        />
      </div>

      <FindingList
        key={step}
        rows={rows}
        ariaLabel="Overflow findings"
        empty={
          step === 'original'
            ? 'Pick a length to stretch the page text and list what breaks.'
            : `Nothing new overflows at ${STEP_LABEL[step]}.`
        }
        allClear={step !== 'original'}
        onHighlight={onHighlight}
        onAdd={addNote}
      />
    </>
  );
}
