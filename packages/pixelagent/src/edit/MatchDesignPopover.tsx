import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getElementDisplayLabel } from '@pixelagent/shared';
import { GlassButton } from '../glass';
import { colorLabel } from './colorModel.js';
import { collectCustomPropNames } from './colorPresets.js';
import {
  diffDeclarations,
  isMatchable,
  matchBlocks,
  parseBlocks,
  readMatchContext,
  type MatchRow,
  type MatchStatus,
} from './matchDesign.js';

interface MatchDesignPopoverProps {
  element: Element | null;
  onApply: (
    changes: Record<string, string>,
    others: Array<{ element: HTMLElement; changes: Record<string, string> }>
  ) => void;
}

const MAX_CANDIDATES = 80;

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

function ownText(element: Element): string {
  return Array.from(element.childNodes)
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

function candidateLabel(element: Element): string {
  const text = ownText(element);
  return text ? `${getElementDisplayLabel(element)} "${text}"` : getElementDisplayLabel(element);
}

function describeCandidate(element: Element): string {
  return [
    getElementDisplayLabel(element),
    element.getAttribute('class') ?? '',
    element.getAttribute('aria-label') ?? '',
    ownText(element),
  ].join(' ');
}

function DesignOverlay({
  element,
  url,
  opacity,
}: {
  element: Element;
  url: string;
  opacity: number;
}) {
  const [rect, setRect] = useState(() => element.getBoundingClientRect());

  useEffect(() => {
    const update = () => setRect(element.getBoundingClientRect());
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [element]);

  return createPortal(
    <img
      className="pa-match-overlay"
      data-pixelagent-picker-portal
      alt=""
      src={url}
      style={{ top: rect.top, left: rect.left, width: rect.width, opacity }}
    />,
    document.body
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
  const [overrides, setOverrides] = useState<Record<number, number>>({});
  const [overlay, setOverlay] = useState<{ url: string; opacity: number } | null>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const anchorRef = useRef<HTMLSpanElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const dialogId = useId();
  const open = css !== null;

  useEffect(() => {
    setCss(null);
    setOverlay(null);
  }, [element]);

  const overlayUrl = overlay?.url;
  useEffect(() => {
    if (!overlayUrl) return;
    return () => URL.revokeObjectURL(overlayUrl);
  }, [overlayUrl]);

  const showImage = (file: File | undefined) => {
    if (!file?.type.startsWith('image/')) return false;
    setOverlay({ url: URL.createObjectURL(file), opacity: 0.5 });
    return true;
  };

  useEffect(() => {
    if (!element) return;
    const onPaste = (e: ClipboardEvent) => {
      if (isEditableTarget(e.composedPath()[0])) return;
      if (showImage(e.clipboardData?.files[0])) {
        e.preventDefault();
        setCss((prev) => prev ?? '');
        return;
      }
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
    setOverrides({});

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

  const tokenNames = useMemo(() => (open ? collectCustomPropNames(document) : []), [open]);
  const candidates = useMemo(
    () =>
      element && open
        ? [
            element,
            ...Array.from(element.querySelectorAll('*'))
              .filter((child) => child instanceof HTMLElement)
              .slice(0, MAX_CANDIDATES),
          ]
        : [],
    [element, open]
  );
  const blocks = useMemo(() => parseBlocks(css ?? ''), [css]);
  const groups = useMemo(() => {
    const matched = matchBlocks(
      blocks.map((block) => block.name),
      candidates.map(describeCandidate)
    );
    return blocks.map((block, i) => {
      const target = blocks.length === 1 ? 0 : (overrides[i] ?? matched[i]);
      const candidate = candidates[target];
      return {
        name: block.name || `Layer ${i + 1}`,
        target,
        rows: candidate
          ? diffDeclarations(block.declarations, readMatchContext(candidate, tokenNames))
          : [],
      };
    });
  }, [blocks, candidates, overrides, tokenNames]);

  const isSelected = (block: number, row: MatchRow) =>
    row.status === 'differs' && !deselected.has(`${block}:${row.property}`);
  const selectedCount = groups.reduce(
    (count, group, i) => count + group.rows.filter((row) => isSelected(i, row)).length,
    0
  );

  const toggle = (key: string) =>
    setDeselected((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const apply = () => {
    const byTarget = new Map<number, Record<string, string>>();
    groups.forEach((group, i) => {
      for (const row of group.rows) {
        if (!isSelected(i, row)) continue;
        byTarget.set(group.target, { ...byTarget.get(group.target), [row.property]: row.pasted });
      }
    });
    const own = byTarget.get(0) ?? {};
    byTarget.delete(0);
    onApply(
      own,
      Array.from(byTarget, ([target, changes]) => ({
        element: candidates[target] as HTMLElement,
        changes,
      }))
    );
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
          data-tip="Match design"
          data-label="Match design"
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
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  showImage(e.dataTransfer.files[0]);
                }}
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

                {groups.length > 0 ? (
                  <div className="pa-match-rows">
                    {groups.map((group, block) => (
                      <div key={block} className="pa-match-block">
                        {groups.length > 1 ? (
                          <div className="pa-match-block-head">
                            <span className="pa-match-block-name">{group.name}</span>
                            <select
                              className="pa-match-block-target"
                              aria-label={`Element for ${group.name}`}
                              value={group.target}
                              onChange={(e) =>
                                setOverrides((prev) => ({
                                  ...prev,
                                  [block]: Number(e.target.value),
                                }))
                              }
                            >
                              <option value={-1}>Skip this layer</option>
                              {candidates.map((candidate, i) => (
                                <option key={i} value={i}>
                                  {candidateLabel(candidate)}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : null}
                        {group.rows.map((row, i) => (
                          <MatchRowItem
                            key={`${row.property}-${i}`}
                            row={row}
                            checked={!deselected.has(`${block}:${row.property}`)}
                            onToggle={() => toggle(`${block}:${row.property}`)}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="pa-text-styles-empty">
                    {css.trim()
                      ? 'No CSS declarations found'
                      : 'Paste CSS copied from a design tool to compare it with this element, or drop an image of the design to lay it over the element.'}
                  </p>
                )}

                <div className="pa-match-overlay-controls">
                  <label className="pa-match-overlay-pick">
                    {overlay ? 'Replace image' : 'Overlay image'}
                    <input
                      type="file"
                      accept="image/*"
                      className="pa-match-overlay-file"
                      onChange={(e) => {
                        showImage(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {overlay ? (
                    <>
                      <input
                        type="range"
                        className="pa-match-overlay-opacity"
                        aria-label="Overlay opacity"
                        min={0}
                        max={1}
                        step={0.05}
                        value={overlay.opacity}
                        onChange={(e) =>
                          setOverlay({ ...overlay, opacity: Number(e.target.value) })
                        }
                      />
                      <button
                        type="button"
                        className="pa-match-overlay-remove"
                        onClick={() => setOverlay(null)}
                      >
                        Remove
                      </button>
                    </>
                  ) : null}
                </div>

                <GlassButton
                  variant="glass-primary"
                  className="pa-match-apply"
                  disabled={selectedCount === 0}
                  onClick={apply}
                >
                  Apply differences{selectedCount > 0 ? ` (${selectedCount})` : ''}
                </GlassButton>
              </div>
            </div>,
            document.body
          )
        : null}
      {element && overlay ? (
        <DesignOverlay element={element} url={overlay.url} opacity={overlay.opacity} />
      ) : null}
    </>
  );
}
