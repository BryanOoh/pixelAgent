import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { AnnotationEntry } from '@pixelagent/shared';
import { ElementOverlay } from '../annotate/ElementOverlay';
import { SegmentedControl, type SegmentOption } from '../edit/SegmentedControl';
import { GlassPanel } from '../glass';
import { CloseIcon, MoveIcon } from '../ui/icons';
import { useDraggable } from '../hooks/useDraggable';
import { LintSection, type LintSectionProps } from '../lint/LintSection';
import { nameOf } from '../stress/componentAt';
import { StressSection } from '../stress/StressSection';
import { NO_ELEMENTS } from './FindingList';

type CheckTab = 'stress' | 'lint';

const TAB_LABEL: Record<CheckTab, string> = { stress: 'Stress', lint: 'Lint' };

const TAB_HINT: Record<CheckTab, string> = {
  stress: 'repeats each text’s own words to find overflow',
  lint: 'compares what is rendered with the page’s own tokens',
};

const TAB_OPTIONS: SegmentOption<CheckTab>[] = (['stress', 'lint'] as const).map((value) => ({
  value,
  title: `${TAB_LABEL[value]}: ${TAB_HINT[value]}`,
  content: TAB_LABEL[value],
}));

type CheckPanelProps = Omit<LintSectionProps, 'onHighlight' | 'onCount'> & {
  annotations: AnnotationEntry[];
  onClose: () => void;
};

export function CheckPanel({ annotations, onAddNote, onClose, ...lintProps }: CheckPanelProps) {
  const [tab, setTab] = useState<CheckTab>('stress');
  const [count, setCount] = useState(0);
  const [highlight, setHighlight] = useState<Element[]>(NO_ELEMENTS);
  const [stressScope, setStressScope] = useState<Element | null>(null);
  const [stressHover, setStressHover] = useState<Element | null>(null);
  const [caption, setCaption] = useState<ReactNode>();
  const onHighlight = useCallback((elements: Element[], next?: ReactNode) => {
    setHighlight(elements);
    setCaption(next);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const { elementRef, isDragging, style, dragHandleProps } = useDraggable({
    computeDefaultPosition: (rect) => ({
      x: window.innerWidth - rect.width - 16,
      y: 16,
    }),
  });

  return (
    <>
      <ElementOverlay
        element={highlight.length === 1 ? highlight[0] : null}
        selected={null}
        multiSelected={highlight.length > 1 ? highlight : NO_ELEMENTS}
        caption={caption}
        labelOf={nameOf}
      />
      <ElementOverlay element={stressHover} selected={null} labelOf={nameOf} />
      {tab === 'stress' && stressScope && (
        <div className="pa-edit-outlines">
          <div className={highlight.length > 0 ? 'pa-outline-receded' : undefined}>
            <ElementOverlay element={null} selected={stressScope} labelOf={nameOf} />
          </div>
        </div>
      )}
      <div
        ref={elementRef}
        className={`pa-session-panel-float pa-notes-float ${isDragging ? 'pa-session-panel-float--dragging' : ''}`}
        style={style}
        role="region"
        aria-label="Check"
      >
        <GlassPanel variant="sheet" side="right" className="pa-edit-panel-glass pa-check-panel">
          <div className="pa-edit-panel-inner">
            <div className="pa-notes-header">
              <button
                type="button"
                className="pa-session-drag"
                aria-label="Drag check panel"
                title="Drag to move"
                {...dragHandleProps}
              >
                <MoveIcon />
              </button>
              <h3 className="pa-session-title">
                Check{count > 0 && ` (${count})`}{' '}
                <span
                  className="pa-edit-meta-badge pa-check-beta"
                  title="Still in testing. It can miss issues or list ones that are fine."
                >
                  Beta
                </span>
              </h3>
              <button
                type="button"
                className="pa-edit-section-action"
                onClick={onClose}
                aria-label="Close check panel"
                title="Close"
              >
                <CloseIcon />
              </button>
            </div>

            <div className="pa-check-band">
              <SegmentedControl options={TAB_OPTIONS} value={tab} ariaLabel="Check" onChange={setTab} />
            </div>

            {tab === 'stress' ? (
              <StressSection
                annotations={annotations}
                onAddNote={onAddNote}
                onHighlight={onHighlight}
                onHover={setStressHover}
                scope={stressScope}
                onScopeChange={setStressScope}
                onCount={setCount}
              />
            ) : (
              <LintSection
                onAddNote={onAddNote}
                onHighlight={onHighlight}
                onCount={setCount}
                {...lintProps}
              />
            )}
          </div>
        </GlassPanel>
      </div>
    </>
  );
}
