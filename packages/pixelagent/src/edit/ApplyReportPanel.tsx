import { Fragment } from 'react';
import type { UnwrittenEdit } from '@pixelagent/shared';
import { shortenSelectorForDisplay } from '@pixelagent/shared';
import { GlassButton, GlassPanel } from '../glass';
import { useDraggable } from '../hooks/useDraggable';
import { ElementLabel } from '../ui/ElementLabel';
import { MoveIcon } from '../ui/icons';

export interface ApplyReport {
  unwritten: UnwrittenEdit[];
  notes: string[];
  copied: boolean;
}

interface ApplyReportPanelProps {
  report: ApplyReport;
  onCopy: () => void;
  onClose: () => void;
}

function whereLabel(edit: UnwrittenEdit): string {
  const file = edit.sourceFile?.split('/').pop();
  const made = edit.madeAt?.split('/').pop();
  return [
    file ? `${file}${edit.lineNumber != null ? `:${edit.lineNumber}` : ''}` : (made ?? 'source unknown'),
    ...(edit.state === 'normal' ? [] : [edit.state]),
    ...(edit.container ?? edit.media ? [edit.container ?? edit.media] : []),
  ].join(' · ');
}

export function ApplyReportPanel({ report, onCopy, onClose }: ApplyReportPanelProps) {
  const { elementRef, isDragging, style, dragHandleProps } = useDraggable({
    computeDefaultPosition: () => ({ x: 16, y: 16 }),
  });
  const count = report.unwritten.reduce((sum, edit) => sum + edit.changes.length, 0);

  return (
    <div
      ref={elementRef}
      className={`pa-session-panel-float ${isDragging ? 'pa-session-panel-float--dragging' : ''}`}
      style={style}
      role="region"
      aria-label="Apply report"
    >
      <GlassPanel variant="sheet" side="left">
        <div className="pa-session-header">
          <div className="pa-session-header-main">
            <button
              type="button"
              className="pa-session-drag"
              aria-label="Drag apply report"
              title="Drag to move"
              {...dragHandleProps}
            >
              <MoveIcon />
            </button>
            <h3 className="pa-session-title">
              {count > 0 ? `Not written (${count})` : `Applied with notes (${report.notes.length})`}
            </h3>
          </div>
          {count > 0 ? (
            <p className="pa-session-subtitle" role="status">
              {report.copied ? 'Copied. Paste it to your agent.' : 'Copy these for your agent.'}
            </p>
          ) : null}
          <div className="pa-session-actions">
            {count > 0 ? (
              <GlassButton
                variant="glass-primary"
                className="pa-glass-btn--sm"
                onClick={onCopy}
              >
                {report.copied ? 'Copy again' : 'Copy'}
              </GlassButton>
            ) : null}
            <GlassButton variant="ghost" onClick={onClose} aria-label="Close apply report">
              ✕
            </GlassButton>
          </div>
        </div>

        <ul className="pa-session-list">
          {report.unwritten.map((edit, i) => (
            <li key={i} className="pa-session-item">
              <div className="pa-session-content">
                <span className="pa-session-target">
                  <ElementLabel label={shortenSelectorForDisplay(edit.elementSelector)} />
                </span>
                {edit.changes.map((change, n) => (
                  <Fragment key={change.property}>
                    <p className="pa-session-note">
                      {change.property}: {change.oldValue} → {change.newValue}
                    </p>
                    {change.reason === edit.changes[n + 1]?.reason ? null : (
                      <p className="pa-session-meta-line" title={change.reason}>
                        {change.reason}
                      </p>
                    )}
                  </Fragment>
                ))}
                <p className="pa-session-meta-line">{whereLabel(edit)}</p>
              </div>
            </li>
          ))}
          {report.notes.map((note) => (
            <li key={note} className="pa-session-item">
              <div className="pa-session-content">
                <p className="pa-session-note">Written, with a note</p>
                <p className="pa-session-meta-line" title={note}>
                  {note}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </GlassPanel>
    </div>
  );
}
