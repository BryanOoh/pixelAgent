import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { HostTheme, PixelAgentChrome, PixelAgentChromeMode } from '@pixelagent/shared';
import { SegmentedControl, type SegmentOption } from '../edit/SegmentedControl';
import { GlassSurface } from '../glass';
import { INTERACT_KEY_LABEL } from '../hooks/useInteractKey';

interface ToolbarSettingsMenuProps {
  open: boolean;
  onClose: () => void;
  hostTheme: HostTheme;
  chrome: PixelAgentChrome;
  chromeMode: PixelAgentChromeMode;
  /** Apply has nowhere to write and falls back to copying. */
  applyCopiesOnly: boolean;
  onChromeModeChange: (mode: PixelAgentChromeMode) => void;
}

const CHROME_OPTIONS: SegmentOption<PixelAgentChromeMode>[] = [
  { value: 'auto', title: 'Pick the glass from the page', content: 'Auto' },
  { value: 'frost', title: 'Frosted glass, for dark pages', content: 'Frosted' },
  { value: 'dim', title: 'Dim glass, for bright pages', content: 'Dim' },
];

const CHROME_LABEL: Record<PixelAgentChrome, string> = { frost: 'Frosted', dim: 'Dim' };

export function ToolbarSettingsMenu({
  open,
  onClose,
  hostTheme,
  chrome,
  chromeMode,
  applyCopiesOnly,
  onChromeModeChange,
}: ToolbarSettingsMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(false);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu?.parentElement) return;
    setBelow(menu.parentElement.getBoundingClientRect().top < menu.offsetHeight + 20);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      if ((target as Element).closest?.('[data-pa-settings-trigger]')) return;
      onClose();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={menuRef}
      className={`pa-settings-menu ${below ? 'pa-settings-menu--below' : ''}`}
      role="dialog"
      aria-label="PixelAgent settings"
    >
      <GlassSurface shape="rect" cornerRadius={18} className="pa-glass-panel pa-settings-menu-panel">
        <div className="pa-settings-menu-inner">
          <h4 className="pa-settings-menu-title">Settings</h4>

          <div className="pa-settings-row">
            <span className="pa-settings-row-label">Glass</span>
            <SegmentedControl
              options={CHROME_OPTIONS}
              value={chromeMode}
              ariaLabel="Glass"
              onChange={onChromeModeChange}
            />
          </div>
          {chromeMode === 'auto' && (
            <p className="pa-settings-hint">
              Auto is using {CHROME_LABEL[chrome]} on this {hostTheme} page.
            </p>
          )}

          {applyCopiesOnly && (
            <div className="pa-settings-section" role="note">
              <span className="pa-settings-row-label">Apply only copies to the clipboard</span>
              <p className="pa-settings-hint">
                The dev-server plugin did not answer, so source files are not edited.
              </p>
            </div>
          )}

          <p className="pa-settings-hint pa-settings-section">
            Hold <kbd className="pa-kbd">{INTERACT_KEY_LABEL}</kbd> to click the page while a mode
            is on.
          </p>
        </div>
      </GlassSurface>
    </div>
  );
}
