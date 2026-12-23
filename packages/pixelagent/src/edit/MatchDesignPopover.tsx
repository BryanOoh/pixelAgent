import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GlassButton } from '../glass';
import { colorLabel } from './colorModel.js';
import {
  diffDeclarations,
  isMatchable,
  parseDeclarations,
  readMatchContext,
  type MatchRow,
  type MatchStatus,
} from './matchDesign.js';

interface MatchDesignPopoverProps {
  element: Element | null;
  onApply: (changes: Record<string, string>) => void;
}

const POPOVER_WIDTH = 340;
const POPOVER_EST_HEIGHT = 440;

const STATUS_LABEL: Record<MatchStatus, string> = {
  differs: 'Differs',
  matches: 'Matches',
  skipped: 'Skipped',
  unsupported: 'Unsupported',
};

function getPickerPortalRootAttributes(): Record<string, string> {
  const root =
    document.querySelector('[data-pixelagent-root]') ??
    document.querySelector('[data-pixelagent-toolbar-portal]');
  const chrome = root?.getAttribute('data-pa-chrome');
  return chrome ? { 'data-pa-chrome': chrome } : {};
}

function IconMatchDesign() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect
        x="2.25"
        y="2.25"
        width="7.5"
        height="7.5"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeDasharray="2 1.6"
      />
      <rect
        x="6.25"
        y="6.25"
        width="7.5"
        height="7.5"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
      />
    </svg>
  );
}

function isEditableTarget(target: EventTarget | undefined): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
}

function displayValue(value: string): string {
  return /^(#|rgb)/.test(value) ? colorLabel(value) : value;
}

function MatchRowItem({
  row,
  checked,
  onToggle,
}: {
  row: MatchRow;
  checked: boolean;
  onToggle: () => void;
}) {
  const differs = row.status === 'differs';
  return (
    <label className={`pa-match-row pa-match-row--${row.status}`}>
      <input
        type="checkbox"
        className="pa-match-row-check"
        checked={differs && checked}
        disabled={!differs}
        onChange={onToggle}
      />
      <span className="pa-match-row-body">
        <span className="pa-match-row-head">
          <code className="pa-match-row-property">{row.property}</code>
          <span className="pa-match-row-status">{STATUS_LABEL[row.status]}</span>
        </span>
        <span className="pa-match-row-values">
          {differs
            ? `${displayValue(row.current) || 'unset'} → ${displayValue(row.pasted)}`
            : displayValue(row.pasted)}
        </span>
        {row.note ? <span className="pa-match-row-note">{row.note}</span> : null}
      </span>
    </label>
  );
}

export function MatchDesignPopover({ element, onApply }: MatchDesignPopoverProps) {
  const [css, setCss] = useState<string | null>(null);
  const [deselected, setDeselected] = useState<ReadonlySet<string>>(new Set());
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const anchorRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const dialogId = useId();
  const open = css !== null;

  useEffect(() => {
    setCss(null);
  }, [element]);

  useEffect(() => {
    if (!element) return;
    const onPaste = (e: ClipboardEvent) => {
      if (isEditableTarget(e.composedPath()[0])) return;
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (!isMatchable(text)) return;
      e.preventDefault();
      setCss(text);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [element]);

  useEffect(() => {
    if (!open) return;
    setDeselected(new Set());

    const reposition = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      let left = rect.left - POPOVER_WIDTH - 12;
      if (left < 12) left = rect.right + 12;
      const top = Math.max(
        12,
        Math.min(rect.top, window.innerHeight - POPOVER_EST_HEIGHT - 12)
      );
      setPos({ top, left });
    };
    const onDocPointer = (e: MouseEvent) => {
      const t = e.target as Node;
      if (anchorRef.current?.contains(t) || popoverRef.current?.contains(t)) return;
      setCss(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCss(null);
    };

    reposition();
    window.addEventListener('mousedown', onDocPointer, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('mousedown', onDocPointer, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', reposition);
    };
  }, [open]);

  const rows = useMemo(
    () =>
      element && css ? diffDeclarations(parseDeclarations(css), readMatchContext(element)) : [],
    [element, css]
  );
  const selected = rows.filter(
    (row) => row.status === 'differs' && !deselected.has(row.property)
  );

  const toggle = (property: string) =>
    setDeselected((prev) => {
      const next = new Set(prev);
      if (!next.delete(property)) next.add(property);
      return next;
    });

  const apply = () => {
    onApply(Object.fromEntries(selected.map((row) => [row.property, row.pasted])));
    setCss(null);
  };

  return (
    <>
      <span ref={anchorRef} className="pa-match-anchor">
        <GlassButton
          variant="ghost"
          className={`pa-edit-rail-btn ${open ? 'pa-glass-btn--active' : ''}`}
          aria-label="Match design"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? dialogId : undefined}
          title="Match design — paste CSS from a design tool"
          disabled={!element}
          onClick={() => setCss(open ? null : '')}
        >
          <IconMatchDesign />
        </GlassButton>
      </span>
      {open
        ? createPortal(
            <div
              className="pa-root pa-root--toolbar-portal pa-text-styles-portal"
              data-pixelagent-picker-portal
              {...getPickerPortalRootAttributes()}
            >
              <div
                ref={popoverRef}
                id={dialogId}
                role="dialog"
                aria-label="Match design"
                className="pa-text-styles pa-match"
                style={{ top: pos.top, left: pos.left, width: POPOVER_WIDTH }}
              >
                <header className="pa-text-styles-header">
                  <span className="pa-text-styles-title">Match design</span>
                  <button
                    type="button"
                    className="pa-text-styles-close"
                    aria-label="Close match design"
                    onClick={() => setCss(null)}
                  >
                    ×
                  </button>
                </header>

                <textarea
                  className="pa-textarea pa-match-input"
                  aria-label="Paste CSS"
                  placeholder="Paste CSS"
                  rows={4}
                  spellCheck={false}
                  autoFocus
                  value={css}
                  onChange={(e) => setCss(e.target.value)}
                />

                {rows.length > 0 ? (
                  <div className="pa-match-rows">
                    {rows.map((row, i) => (
                      <MatchRowItem
                        key={`${row.property}-${i}`}
                        row={row}
                        checked={!deselected.has(row.property)}
                        onToggle={() => toggle(row.property)}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="pa-text-styles-empty">
                    {css.trim()
                      ? 'No CSS declarations found'
                      : 'Paste CSS copied from a design tool to compare it with this element.'}
                  </p>
                )}

                <GlassButton
                  variant="glass-primary"
                  className="pa-match-apply"
                  disabled={selected.length === 0}
                  onClick={apply}
                >
                  Apply differences{selected.length > 0 ? ` (${selected.length})` : ''}
                </GlassButton>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
