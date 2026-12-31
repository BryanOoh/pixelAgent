import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type {
  AnnotateCaptureMode,
  HostTheme,
  PixelAgentChrome,
  PixelAgentChromeMode,
} from '@pixelagent/shared';
import type { PixelAgentMode } from '../PixelAgent';
import { discardedByApply, type EditToolbarApi } from '../edit/EditPanel';
import { GlassButton, GlassSurface } from '../glass';
import { useDraggable } from '../hooks/useDraggable';
import { INTERACT_KEY_LABEL } from '../hooks/useInteractKey';
import { CloseIcon, SettingsIcon } from '../ui/icons';
import { ToolbarSettingsMenu } from '../ui/ToolbarSettingsMenu';
import { CopyFeedbackSlot, isCopyAllFeedback } from '../ui/CopyFeedbackSlot';
import { PixelAgentIcon } from './PixelAgentIcon';
import { applyStatusTone } from '../edit/submitApply';

interface ToolbarProps {
  rootAttributes: Record<string, string>;
  hostTheme: HostTheme;
  chrome: PixelAgentChrome;
  chromeMode: PixelAgentChromeMode;
  applyCopiesOnly: boolean;
  onChromeModeChange: (mode: PixelAgentChromeMode) => void;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  onCloseSettings: () => void;
  active: boolean;
  mode: PixelAgentMode;
  captureMode: AnnotateCaptureMode;
  annotationCount: number;
  multiSelectCount: number;
  copyStatus: string | null;
  copyAllFrom: 'toolbar' | 'session' | null;
  onActivate: (mode: ActiveMode) => void;
  editApi: EditToolbarApi | null;
  blockedMode: PixelAgentMode | null;
  handoff: boolean;
  onDeactivate: () => void;
  onCopyAll: () => void;
  onCaptureModeChange: (mode: AnnotateCaptureMode) => void;
  onConfirmMultiSelect: () => void;
}

type ActiveMode = Exclude<PixelAgentMode, 'idle'>;

const MODES: { id: ActiveMode; label: string; hint: string }[] = [
  { id: 'annotate', label: 'Annotate', hint: 'Leave notes on elements for your agent' },
  { id: 'edit', label: 'Edit', hint: 'Change styles on the page, then apply them to source' },
  { id: 'check', label: 'Check', hint: 'Scan the page for design issues (beta)' },
];

const CAPTURE_OPTIONS: { id: AnnotateCaptureMode; label: string; hint: string }[] = [
  { id: 'element', label: 'Click', hint: `Click an element to note it. Hold ${INTERACT_KEY_LABEL} to click the page instead` },
  { id: 'area', label: 'Area', hint: 'Drag a box around a part of the page' },
  { id: 'multi', label: 'Multi', hint: 'Pick several elements for one note' },
];

function useSegmentThumb(pressed: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const tabs = ref.current;
    if (!tabs) return;
    const measure = () => {
      const tab = tabs.querySelector<HTMLElement>('[aria-pressed="true"]');
      setThumb(tab ? { left: tab.offsetLeft, width: tab.offsetWidth } : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(tabs);
    return () => observer.disconnect();
  }, [pressed]);
  return { ref, thumb };
}

function SegmentThumb({ thumb }: { thumb: { left: number; width: number } | null }) {
  return thumb ? (
    <span
      className="pa-toolbar-thumb"
      style={{ width: thumb.width, transform: `translateX(${thumb.left}px)` }}
      aria-hidden="true"
    />
  ) : null;
}

function CaptureTabs({
  value,
  onChange,
}: {
  value: AnnotateCaptureMode;
  onChange: (mode: AnnotateCaptureMode) => void;
}) {
  const { ref, thumb } = useSegmentThumb(value);
  return (
    <div
      ref={ref}
      className="pa-toolbar-segment pa-toolbar-segment--capture"
      role="group"
      aria-label="Capture mode"
    >
      <SegmentThumb thumb={thumb} />
      {CAPTURE_OPTIONS.map(({ id, label, hint }) => (
        <GlassButton
          key={id}
          className="pa-toolbar-tab"
          aria-pressed={value === id}
          title={hint}
          onClick={() => onChange(id)}
        >
          {label}
        </GlassButton>
      ))}
    </div>
  );
}

function ToolbarPiece({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <GlassSurface
      shape="capsule"
      className={`pa-toolbar-glass ${className}`.trim()}
      intensity="enhanced"
    >
      <div className="pa-toolbar-inner">{children}</div>
    </GlassSurface>
  );
}

const VERSION_SLOTS = 3;
const PEEK_LINES = 3;
const PEEK_WIDTH = 344;

interface VersionPeek {
  id: number;
  left: number;
}

function VersionStrip({
  api,
  onPeek,
}: {
  api: EditToolbarApi;
  onPeek: (id: number | null, slot?: Element) => void;
}) {
  const { versions, activeVersion } = api;
  const spare = Math.max(0, VERSION_SLOTS - versions.length - 1);
  const step = (e: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = versions[index + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0)];
    if (!next || next === versions[index]) return;
    e.preventDefault();
    api.selectVersion(next.id);
    const slots = e.currentTarget
      .closest('.pa-versions')
      ?.querySelectorAll<HTMLElement>('.pa-version-slot[aria-pressed]');
    slots?.[versions.indexOf(next)]?.focus();
  };

  return (
    <div
      className="pa-versions"
      role="group"
      aria-label="Versions"
      data-several={versions.length > 3 || undefined}
      data-crowded={versions.length > 5 || undefined}
    >
      <button
        type="button"
        className="pa-version-slot pa-version-slot--add"
        aria-label="New version"
        title="Keep these changes as a version and continue in a copy"
        onClick={api.addVersion}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      {versions.map(({ id, count, summary, thumb }, index) => {
        const current = id === activeVersion;
        return (
          <span key={id} className="pa-version-cell">
            <button
              type="button"
              className="pa-version-slot"
              aria-pressed={current}
              aria-label={`Version ${id}, ${count} change${count === 1 ? '' : 's'}`}
              onClick={() => api.selectVersion(id)}
              onKeyDown={(e) => step(e, index)}
              onPointerEnter={(e) => onPeek(id, e.currentTarget)}
              onPointerLeave={() => onPeek(null)}
              onFocus={(e) => e.currentTarget.matches(':focus-visible') && onPeek(id, e.currentTarget)}
              onBlur={() => onPeek(null)}
            >
              <span className="pa-version-tag">V{id}</span>
              {thumb ? (
                <img src={thumb.slot} alt="" draggable={false} />
              ) : (
                <span className="pa-version-value">{summary[0]?.split(' ').slice(1).join(' ')}</span>
              )}
            </button>
            {current && versions.length > 1 && (
              <button
                type="button"
                className="pa-version-drop"
                aria-label={`Delete V${id}`}
                title={`Delete V${id}`}
                onClick={() => {
                  onPeek(null);
                  api.removeVersion(id);
                }}
              >
                <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
                  <path d="M1 1l6 6M7 1 1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            )}
          </span>
        );
      })}
      {Array.from({ length: spare }, (_, i) => (
        <span key={i} className="pa-version-slot pa-version-slot--empty" aria-hidden="true" />
      ))}
    </div>
  );
}

export function Toolbar({
  rootAttributes,
  hostTheme,
  chrome,
  chromeMode,
  applyCopiesOnly,
  onChromeModeChange,
  settingsOpen,
  onToggleSettings,
  onCloseSettings,
  active,
  mode,
  captureMode,
  annotationCount,
  multiSelectCount,
  copyStatus,
  copyAllFrom,
  onActivate,
  editApi,
  blockedMode,
  handoff,
  onDeactivate,
  onCopyAll,
  onCaptureModeChange,
  onConfirmMultiSelect,
}: ToolbarProps) {
  const { elementRef, isDragging, style, dragHandleProps } = useDraggable({ keepCentered: true });
  const { ref: tabsRef, thumb } = useSegmentThumb(active ? mode : null);
  const [peek, setPeek] = useState<VersionPeek | null>(null);
  const editing = active && mode === 'edit' ? editApi : null;
  const peeked = editing?.versions.find((v) => v.id === peek?.id);
  const discards = editing && !handoff ? discardedByApply(editing) : '';
  const applyTarget = discards ? ` V${editing?.activeVersion}` : '';
  const applyHint = discards
    ? `Writes V${editing?.activeVersion} to your code and discards ${discards}`
    : undefined;
  const removed = editing?.removedVersion ?? null;
  const [undoExpired, setUndoExpired] = useState<number | null>(null);
  useEffect(() => {
    if (removed === null) return setUndoExpired(null);
    const timer = window.setTimeout(() => setUndoExpired(removed), 6000);
    return () => window.clearTimeout(timer);
  }, [removed]);
  const toolbar = (
    <div
      ref={elementRef}
      className={`pa-toolbar-float ${isDragging ? 'pa-toolbar-float--dragging' : ''} ${
        active ? 'pa-toolbar-float--active' : ''
      }`}
      style={style}
      role="toolbar"
      aria-label="PixelAgent"
    >
      {!active && (
        <ToolbarSettingsMenu
          open={settingsOpen}
          onClose={onCloseSettings}
          hostTheme={hostTheme}
          chrome={chrome}
          chromeMode={chromeMode}
          applyCopiesOnly={applyCopiesOnly}
          onChromeModeChange={onChromeModeChange}
        />
      )}

      {peeked && peek && (
        <span className="pa-version-peek" style={{ left: peek.left }} aria-hidden="true">
          {peeked.thumb && <img src={peeked.thumb.peek} alt="" />}
          <span className="pa-version-peek-title">
            V{peeked.id}
            {peeked.id === editing?.activeVersion ? ' · on the page' : ''}
          </span>
          {peeked.summary.length === 0 && <span>No changes yet</span>}
          {peeked.summary.slice(0, PEEK_LINES).map((line) => (
            <span key={line} className="pa-version-peek-line">
              {line}
            </span>
          ))}
          {peeked.summary.length > PEEK_LINES && <span>+{peeked.summary.length - PEEK_LINES} more</span>}
        </span>
      )}

      {editing && removed !== null && undoExpired !== removed && (
        <span className="pa-toolbar-blocked pa-version-undo" role="status">
          V{removed} deleted
          <button type="button" onClick={editing.restoreVersion}>
            Undo
          </button>
        </span>
      )}

      {blockedMode && (
        <span className="pa-toolbar-blocked" role="status">
          Apply or Reset to open {MODES.find((m) => m.id === blockedMode)?.label}
        </span>
      )}

      <ToolbarPiece>
        <button
          type="button"
          className="pa-toolbar-drag"
          aria-label="Drag PixelAgent toolbar"
          title="Drag to move"
          {...dragHandleProps}
        >
          <PixelAgentIcon size={22} />
        </button>
      </ToolbarPiece>

      <ToolbarPiece>
        <div ref={tabsRef} className="pa-toolbar-segment">
          <SegmentThumb thumb={thumb} />
          {MODES.map(({ id, label, hint }) => {
            const pressed = active && mode === id;
            return (
              <GlassButton
                key={id}
                className="pa-toolbar-tab"
                aria-pressed={pressed}
                title={hint}
                onClick={() => !pressed && onActivate(id)}
              >
                {label}
                {id === 'annotate' && !pressed && annotationCount > 0 && (
                  <span className="pa-toolbar-tab-count" aria-hidden="true">
                    {annotationCount}
                  </span>
                )}
              </GlassButton>
            );
          })}
        </div>
      </ToolbarPiece>

      {active && mode === 'edit' && editApi && (editApi.versions.length > 1 || editApi.ownPendingCount > 0) && (
        <ToolbarPiece className="pa-toolbar-piece--actions pa-toolbar-piece--versions">
          <VersionStrip
            api={editApi}
            onPeek={(id, slot) => {
              const bar = elementRef.current;
              if (id === null || !slot || !bar) return setPeek(null);
              const box = slot.getBoundingClientRect();
              const centre = Math.min(
                Math.max(box.left + box.width / 2, PEEK_WIDTH / 2 + 8),
                window.innerWidth - PEEK_WIDTH / 2 - 8
              );
              setPeek({ id, left: centre - bar.getBoundingClientRect().left });
            }}
          />
        </ToolbarPiece>
      )}

      {active && mode === 'edit' && editApi && (editApi.pendingCount > 0 || editApi.versions.length > 1 || editApi.canUndo) && (
        <ToolbarPiece
          className={`pa-toolbar-piece--actions ${blockedMode ? 'pa-toolbar-piece--nudge' : ''}`}
        >
          <GlassButton variant="ghost" onClick={editApi.undo} disabled={!editApi.canUndo}>
            Undo
          </GlassButton>
          <GlassButton
            variant="ghost"
            onClick={editApi.reset}
            disabled={editApi.ownPendingCount === 0}
          >
            Reset
          </GlassButton>
          <GlassButton
            variant="glass-primary"
            onClick={editApi.apply}
            disabled={editApi.pendingCount === 0}
            title={applyHint}
            aria-label={
              handoff
                ? `Copy handoff (${editApi.pendingCount})`
                : applyHint
                  ? `Apply${applyTarget}, ${editApi.pendingCount} change${editApi.pendingCount === 1 ? '' : 's'}. Discards ${discards}`
                  : `Apply all changes (${editApi.pendingCount})`
            }
          >
            {handoff ? 'Copy handoff' : `Apply${applyTarget} (${editApi.pendingCount})`}
          </GlassButton>
        </ToolbarPiece>
      )}

      {active && (mode === 'annotate' || mode === 'check') && (
        <ToolbarPiece className="pa-toolbar-piece--actions">
          {mode === 'annotate' && (
            <>
<CaptureTabs value={captureMode} onChange={onCaptureModeChange} />
              {multiSelectCount > 0 && (
                <GlassButton
                  variant="glass-primary"
                  onClick={onConfirmMultiSelect}
                  aria-label="Annotate selected elements"
                >
                  Note ({multiSelectCount})
                </GlassButton>
              )}
            </>
          )}
          <CopyFeedbackSlot
            feedback={copyAllFrom === 'toolbar' ? copyStatus : null}
            slotClassName="pa-copy-feedback-slot--toolbar"
          >
            <GlassButton
              variant="glass-primary"
              onClick={onCopyAll}
              disabled={annotationCount === 0}
              aria-label={
                annotationCount > 0
                  ? `Copy all annotations (${annotationCount})`
                  : 'Copy all annotations'
              }
            >
              {annotationCount > 0 ? `Copy (${annotationCount})` : 'Copy'}
            </GlassButton>
          </CopyFeedbackSlot>
        </ToolbarPiece>
      )}

      <ToolbarPiece>
        {copyStatus && !isCopyAllFeedback(copyStatus) && copyStatus !== 'Copied!' && (
          <span
            className={`pa-status pa-toolbar-status pa-status--${applyStatusTone(copyStatus)}`}
            role="status"
          >
            {copyStatus}
          </span>
        )}
        {active ? (
          <GlassButton
            variant="icon"
            className="pa-toolbar-close"
            onClick={onDeactivate}
            aria-label="Close"
            title="Close"
          >
            <CloseIcon />
          </GlassButton>
        ) : (
          <GlassButton
            variant="icon"
            className="pa-toolbar-settings"
            data-pa-settings-trigger
            onClick={onToggleSettings}
            aria-label="PixelAgent settings"
            aria-expanded={settingsOpen}
            title="Settings"
          >
            <SettingsIcon />
          </GlassButton>
        )}
      </ToolbarPiece>
    </div>
  );

  return createPortal(
    <div
      className="pa-root pa-root--toolbar-portal"
      data-pixelagent-toolbar-portal
      {...rootAttributes}
    >
      {toolbar}
    </div>,
    document.body
  );
}
