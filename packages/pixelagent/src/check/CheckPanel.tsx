import { useCallback, useState } from 'react';
import { ElementOverlay } from '../annotate/ElementOverlay';
import { SegmentedControl, type SegmentOption } from '../edit/SegmentedControl';
import { GlassPanel } from '../glass';
import { useDraggable } from '../hooks/useDraggable';
import { LintSection } from '../lint/LintSection';
import { StressSection } from '../stress/StressSection';
import { NO_ELEMENTS } from './FindingList';

type CheckTab = 'stress' | 'lint';

const TAB_LABEL: Record<CheckTab, string> = { stress: 'Stress', lint: 'Lint' };

const TAB_SUBTITLE: Record<CheckTab, string> = {
  stress: 'Repeats each text’s own words to find overflow',
  lint: 'Compares what is rendered with the page’s own tokens',
};

const TAB_OPTIONS: SegmentOption<CheckTab>[] = (['stress', 'lint'] as const).map((value) => ({
  value,
  title: TAB_LABEL[value],
  content: <span className="pa-segmented-type">{TAB_LABEL[value]}</span>,
}));

interface CheckPanelProps {
  onAddNote: (elements: Element[], note: string) => void;
}

export function CheckPanel({ onAddNote }: CheckPanelProps) {
  const [tab, setTab] = useState<CheckTab>('stress');
  const [highlight, setHighlight] = useState<Element[]>(NO_ELEMENTS);
  const [caption, setCaption] = useState<string>();
  const onHighlight = useCallback((elements: Element[], next?: string) => {
    setHighlight(elements);
    setCaption(next);
  }, []);

  const { elementRef, isDragging, style, dragHandleProps } = useDraggable({
    computeDefaultPosition: (rect) => ({
      x: window.innerWidth - rect.width - 16,
      y: 16,
    }),
  });

  const Section = tab === 'stress' ? StressSection : LintSection;

  return (
    <>
      <ElementOverlay
        element={highlight.length === 1 ? highlight[0] : null}
        selected={null}
        multiSelected={highlight.length > 1 ? highlight : NO_ELEMENTS}
        caption={caption}
      />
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
                aria-label="Drag check panel"
                title="Drag to move"
                {...dragHandleProps}
              >
                <span className="pa-session-grip" aria-hidden="true">
                  <span /><span /><span /><span /><span /><span />
                </span>
              </button>
              <h3 className="pa-session-title">Check</h3>
            </div>
            <p className="pa-session-subtitle">{TAB_SUBTITLE[tab]}</p>
          </div>

          <div className="pa-stress-steps">
            <SegmentedControl options={TAB_OPTIONS} value={tab} ariaLabel="Check" onChange={setTab} />
          </div>

          <Section onAddNote={onAddNote} onHighlight={onHighlight} />
        </GlassPanel>
      </div>
    </>
  );
}
