import { useEffect, useRef, useState } from 'react';
import {
  getEditableTextInfo,
  getElementDisplayLabel,
  getWindowSelectionText,
} from '@pixelagent/shared';
import { GlassButton, GlassPanel } from '../glass';
import { useElementRect } from '../hooks/useElementRect';
import { computeAnnotationPopoverPosition } from './popoverPosition';
import { ElementLabel } from '../ui/ElementLabel';
import { boxRect, objectBox, type SceneObject } from '../edit/threeObject';

interface AnnotationPopoverProps {
  elements: Element[];
  areaBbox?: { x: number; y: number; width: number; height: number };
  /** A three.js object on the canvas in `elements`; the popover sits by it and names it. */
  object?: SceneObject;
  onSubmit: (note: string) => void;
  onCancel: () => void;
}

export function AnnotationPopover({
  elements,
  areaBbox,
  object,
  onSubmit,
  onCancel,
}: AnnotationPopoverProps) {
  const [note, setNote] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const primary = elements[0] ?? null;

  const objectCorners = object ? objectBox(object) : null;
  const anchorRect = areaBbox
    ? new DOMRect(areaBbox.x, areaBbox.y, areaBbox.width, areaBbox.height)
    : objectCorners
      ? boxRect(objectCorners)
      : null;
  const elementRect = useElementRect(primary);
  const rect = anchorRect ?? elementRect;

  const selectedText = getWindowSelectionText();
  const textInfo = primary ? getEditableTextInfo(primary) : { kind: 'none' as const, value: '' };
  const elementText = textInfo.kind !== 'none' ? textInfo.value : undefined;

  const placed = rect !== null;
  useEffect(() => {
    inputRef.current?.focus();
  }, [elements, placed]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  if (!rect) return null;

  const pos = computeAnnotationPopoverPosition(rect);
  const selectorLabel =
    elements.length > 1
      ? `${elements.length} elements`
      : primary
        ? getElementDisplayLabel(primary)
        : 'Area selection';

  const handleSubmit = () => {
    if (note.trim()) onSubmit(note);
  };

  return (
    <GlassPanel variant="popover" className="pa-note-popover" style={{ top: pos.top, left: pos.left }}>
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Add annotation"
        className="pa-popover-body"
      >
        <div className="pa-edit-meta-row">
          {object ? (
            <ElementLabel tag={object.object.type} label={object.object.name || object.object.type} />
          ) : (
            <ElementLabel label={selectorLabel} />
          )}
        </div>

        {(selectedText || (elements.length === 1 && elementText)) && (
          <ul className="pa-changes-list">
            {selectedText && (
              <li className="pa-changes-row pa-popover-context-row">
                <span className="pa-changes-prop">Selected</span>
                <span className="pa-popover-context-text" title={selectedText}>
                  {selectedText}
                </span>
              </li>
            )}
            {elements.length === 1 && elementText && elementText !== selectedText && (
              <li className="pa-changes-row pa-popover-context-row">
                <span className="pa-changes-prop">Element</span>
                <span className="pa-popover-context-text" title={elementText}>
                  {elementText}
                </span>
              </li>
            )}
          </ul>
        )}

        <label className="pa-field-stack">
          <span className="pa-edit-field-label">Note</span>
          <textarea
            ref={inputRef}
            className="pa-textarea"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Describe the change…"
            rows={3}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                handleSubmit();
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                onCancel();
              }
            }}
          />
        </label>

        <div className="pa-popover-actions">
          <GlassButton variant="ghost" title="Esc" onClick={onCancel}>
            Cancel
          </GlassButton>
          <GlassButton
            variant="glass-primary"
            title="⌘↵"
            onClick={handleSubmit}
            disabled={!note.trim()}
          >
            Add
          </GlassButton>
        </div>
      </div>
    </GlassPanel>
  );
}
