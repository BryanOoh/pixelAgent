import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type {
  AnnotateCaptureMode,
  HostTheme,
  PixelAgentChrome,
  PixelAgentChromeMode,
} from '@pixelagent/shared';
import type { PixelAgentMode } from '../PixelAgent';
import type { EditToolbarApi } from '../edit/EditPanel';
import { GlassButton, GlassSurface } from '../glass';
import { useDraggable } from '../hooks/useDraggable';
import { SettingsIcon } from '../ui/icons';
import { ToolbarSettingsMenu } from '../ui/ToolbarSettingsMenu';
import { CopyFeedbackSlot, isCopyAllFeedback } from '../ui/CopyFeedbackSlot';
import { PixelAgentIcon } from './PixelAgentIcon';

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
  { id: 'check', label: 'Check', hint: 'Scan the page for design issues' },
];

const CAPTURE_OPTIONS: AnnotateCaptureMode[] = ['element', 'area', 'multi'];

const CAPTURE_LABELS: Record<AnnotateCaptureMode, string> = {
  element: 'Click',
  area: 'Area',
  multi: 'Multi',
};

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
  const tabsRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const tabs = tabsRef.current;
    if (!tabs) return;
    const measure = () => {
      const tab = tabs.querySelector<HTMLElement>('[aria-pressed="true"]');
      setThumb(tab ? { left: tab.offsetLeft, width: tab.offsetWidth } : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(tabs);
    return () => observer.disconnect();
  }, [active, mode]);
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
          {thumb && (
            <span
              className="pa-toolbar-thumb"
              style={{ width: thumb.width, transform: `translateX(${thumb.left}px)` }}
              aria-hidden="true"
            />
          )}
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

      {active && mode === 'edit' && editApi && editApi.pendingCount > 0 && (
        <ToolbarPiece
          className={`pa-toolbar-piece--actions ${blockedMode ? 'pa-toolbar-piece--nudge' : ''}`}
        >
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
            aria-label={
              handoff
                ? `Copy handoff (${editApi.pendingCount})`
                : `Apply all changes (${editApi.pendingCount})`
            }
          >
            {handoff ? 'Copy handoff' : `Apply (${editApi.pendingCount})`}
          </GlassButton>
        </ToolbarPiece>
      )}

      {active && (mode === 'annotate' || mode === 'check') && (
        <ToolbarPiece className="pa-toolbar-piece--actions">
          {mode === 'annotate' && (
            <>
              <select
                className="pa-select pa-toolbar-capture-select"
                value={captureMode}
                onChange={(e) => onCaptureModeChange(e.target.value as AnnotateCaptureMode)}
                aria-label="Capture mode"
              >
                {CAPTURE_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {CAPTURE_LABELS[option]}
                  </option>
                ))}
              </select>
              {multiSelectCount > 0 && (
                <GlassButton
                  variant="glass-primary"
                  onClick={onConfirmMultiSelect}
                  aria-label="Annotate selected elements"
                >
                  {multiSelectCount}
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
          <span className="pa-status pa-toolbar-status" role="status">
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
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path
                d="M3 3L11 11M11 3L3 11"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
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

  if (typeof document === 'undefined') return toolbar;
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
