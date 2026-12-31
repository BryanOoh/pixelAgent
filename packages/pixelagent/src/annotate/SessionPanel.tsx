import { useEffect, useRef, useState } from 'react';
import type { AnnotationEntry } from '@pixelagent/shared';
import { getAnnotationSessionDisplay } from '@pixelagent/shared';
import { GlassButton, GlassPanel } from '../glass';
import { useDraggable } from '../hooks/useDraggable';
import { IconContent, IconFile } from '../edit/EditActionIcons';
import { isCopyAllFeedback } from '../ui/CopyFeedbackSlot';
import { ElementLabel } from '../ui/ElementLabel';
import { CloseIcon, MoveIcon, TrashIcon } from '../ui/icons';

interface SessionPanelProps {
  annotations: AnnotationEntry[];
  onClose: () => void;
  /** Off while the note popover is open, so its Escape only cancels the note. */
  escapeCloses: boolean;
  onCopyAll: () => void | Promise<void>;
  onCopyOne: (id: string) => void | Promise<void>;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: Partial<AnnotationEntry>) => void;
  activeId: string | null;
  onActiveChange: (id: string | null) => void;
  copyStatus: string | null;
  copiedEntryId: string | null;
  copyAllFrom: 'toolbar' | 'session' | null;
}

export function SessionPanel({
  annotations,
  onClose,
  escapeCloses,
  onCopyAll,
  onCopyOne,
  onRemove,
  onUpdate,
  activeId,
  onActiveChange,
  copyStatus,
  copiedEntryId,
  copyAllFrom,
}: SessionPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');

  const { elementRef: panelRef, isDragging, style, dragHandleProps } = useDraggable({
    computeDefaultPosition: (rect) => ({
      x: window.innerWidth - rect.width - 16,
      y: 16,
    }),
  });

  const focusAfterRender = useRef<string | null>(null);
  useEffect(() => {
    if (!focusAfterRender.current) return;
    panelRef.current?.querySelector<HTMLElement>(focusAfterRender.current)?.focus();
    focusAfterRender.current = null;
  });

  const endEdit = (id: string) => {
    focusAfterRender.current = `[data-note="${id}"] [data-action="edit"]`;
    setEditingId(null);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (editingId) endEdit(editingId);
      else if (escapeCloses) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, escapeCloses, editingId]);

  const startEdit = (entry: AnnotationEntry) => {
    setEditingId(entry.id);
    setDraftNote(entry.note);
  };

  const saveEdit = (id: string) => {
    if (!draftNote.trim()) return;
    onUpdate(id, { note: draftNote.trim() });
    endEdit(id);
  };

  const remove = (index: number) => {
    const neighbour = annotations[index + 1] ?? annotations[index - 1];
    focusAfterRender.current = neighbour
      ? `[data-note="${neighbour.id}"] [data-action="remove"]`
      : null;
    onRemove(annotations[index].id);
  };

  const copiedIndex =
    copyStatus === 'Copied!' ? annotations.findIndex((entry) => entry.id === copiedEntryId) : -1;

  const copyAllFeedback =
    copyAllFrom === 'session' && isCopyAllFeedback(copyStatus) ? copyStatus : null;

  return (
    <div
      ref={panelRef}
      className={`pa-session-panel-float pa-notes-float ${isDragging ? 'pa-session-panel-float--dragging' : ''}`}
      style={style}
      role="region"
      aria-label="Notes"
    >
      <GlassPanel variant="sheet" side="right" className="pa-edit-panel-glass">
        <div className="pa-edit-panel-inner">
          <div className="pa-notes-header">
            <button
              type="button"
              className="pa-session-drag"
              aria-label="Drag notes panel"
              title="Drag to move"
              {...dragHandleProps}
            >
              <MoveIcon />
            </button>
            <h3 className="pa-session-title">Notes ({annotations.length})</h3>
            <button
              type="button"
              className="pa-edit-section-action"
              onClick={onClose}
              aria-label="Close notes panel"
              title="Close"
            >
              <CloseIcon />
            </button>
          </div>

          <div className="pa-edit-panel-scroll">
            <ul className="pa-changes-list pa-notes">
              {annotations.map((entry, index) => {
                const display = getAnnotationSessionDisplay(entry);
                const file = entry.sourceFile?.split('/').pop();
                const quote = (entry.selectedText ?? entry.elementText)?.replace(/\s+/g, ' ').trim();
                const editing = editingId === entry.id;
                const number = index + 1;
                return (
                  <li
                    key={entry.id}
                    className="pa-changes-group pa-notes-item"
                    data-note={entry.id}
                    data-active={activeId === entry.id || undefined}
                    onMouseEnter={() => onActiveChange(entry.id)}
                    onMouseLeave={() => onActiveChange(null)}
                    onFocus={() => onActiveChange(entry.id)}
                    onBlur={() => onActiveChange(null)}
                  >
                    <div className="pa-edit-meta-row" title={display.target}>
                      <span className="pa-toolbar-tab-count">{number}</span>
                      <ElementLabel label={display.target} />
                      {editing ? null : (
                        <span className="pa-notes-actions">
                          <GlassButton
                            variant="glass-primary"
                            className="pa-glass-btn--sm"
                            onClick={() => onCopyOne(entry.id)}
                            aria-label={`Copy note ${number}`}
                          >
                            {copiedIndex === index ? 'Copied' : 'Copy'}
                          </GlassButton>
                          <button
                            type="button"
                            className="pa-edit-section-action"
                            data-action="edit"
                            onClick={() => startEdit(entry)}
                            aria-label={`Edit note ${number}`}
                            title="Edit note"
                          >
                            <IconContent />
                          </button>
                          <button
                            type="button"
                            className="pa-edit-section-action"
                            data-action="remove"
                            onClick={() => remove(index)}
                            aria-label={`Remove note ${number}`}
                            title="Remove"
                          >
                            <TrashIcon />
                          </button>
                        </span>
                      )}
                    </div>
                    {editing ? (
                      <>
                        <textarea
                          className="pa-textarea pa-edit-text-input"
                          aria-label={`Note ${number}`}
                          value={draftNote}
                          onChange={(e) => setDraftNote(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                              e.preventDefault();
                              saveEdit(entry.id);
                            }
                          }}
                          rows={3}
                          autoFocus
                          onFocus={(e) => e.currentTarget.setSelectionRange(draftNote.length, draftNote.length)}
                        />
                        <div className="pa-popover-actions">
                          <GlassButton variant="ghost" onClick={() => endEdit(entry.id)}>
                            Cancel
                          </GlassButton>
                          <GlassButton
                            variant="glass-primary"
                            onClick={() => saveEdit(entry.id)}
                            disabled={!draftNote.trim()}
                          >
                            Save
                          </GlassButton>
                        </div>
                      </>
                    ) : (
                      <p className="pa-notes-text">{display.note}</p>
                    )}
                    {!editing && (file || quote) && (
                      <div className="pa-edit-meta-row">
                        {file && (
                          <span className="pa-edit-source pa-notes-source" title={entry.sourceFile ?? undefined}>
                            <IconFile className="pa-edit-source-icon" />
                            <code>
                              {file}
                              {entry.lineNumber != null ? `:${entry.lineNumber}` : ''}
                            </code>
                          </span>
                        )}
                        {quote && (
                          <span className="pa-edit-empty-sub pa-notes-quote" title={quote}>
                            {quote}
                          </span>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          <GlassButton
            variant="glass-primary"
            className="pa-changes-apply"
            onClick={onCopyAll}
          >
            {copyAllFeedback ?? 'Copy all'}
          </GlassButton>
          <span className="pa-notes-status" role="status">
            {copiedIndex >= 0 ? `Note ${copiedIndex + 1} copied` : copyAllFeedback}
          </span>
        </div>
      </GlassPanel>
    </div>
  );
}
