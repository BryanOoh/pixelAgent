import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  applyHostThemeToDocument,
  DEFAULT_PIXEL_AGENT_UI_SETTINGS,
  detectHostThemeFromDocument,
  pixelAgentRootAttributes,
  readHostThemeFromDocument,
  resolvePixelAgentChrome,
  type HostTheme,
  type PixelAgentUiSettings,
} from '@pixelagent/shared';

export interface UsePixelAgentUiOptions {
  ui?: PixelAgentUiSettings;
  hostTheme?: HostTheme;
  onHostThemeChange?: (theme: HostTheme) => void;
}

export function usePixelAgentUi({
  ui,
  hostTheme: controlledHostTheme,
  onHostThemeChange,
}: UsePixelAgentUiOptions) {
  const mergedUi = useMemo(
    () => ({ ...DEFAULT_PIXEL_AGENT_UI_SETTINGS, ...ui }),
    [ui]
  );

  const [internalHostTheme, setInternalHostTheme] = useState<HostTheme>(
    () =>
      controlledHostTheme ??
      readHostThemeFromDocument(mergedUi) ??
      detectHostThemeFromDocument() ??
      'dark'
  );

  const [settingsOpen, setSettingsOpen] = useState(false);

  const hostTheme = controlledHostTheme ?? internalHostTheme;

  useEffect(() => {
    if (controlledHostTheme !== undefined) return;

    const sync = () => {
      const read = readHostThemeFromDocument(mergedUi) ?? detectHostThemeFromDocument();
      if (read) setInternalHostTheme(read);
    };

    sync();
    // Hosts without the theme attribute usually switch themes with a class or
    // inline style on <html> or <body>, or by following the OS setting.
    const observer = new MutationObserver(sync);
    const watch = {
      attributes: true,
      attributeFilter: [mergedUi.hostThemeAttribute, 'class', 'style'],
    };
    observer.observe(document.documentElement, watch);
    observer.observe(document.body, watch);
    // Stylesheets added or rewritten after mount (late <link>, CSS-in-JS style
    // tags, HMR) change the background with no attribute change. Rules added
    // through CSSOM insertRule are not observable and are not caught.
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)');
    prefersDark.addEventListener('change', sync);
    // Stylesheets that set the page background may land after mount.
    window.addEventListener('load', sync);
    return () => {
      observer.disconnect();
      prefersDark.removeEventListener('change', sync);
      window.removeEventListener('load', sync);
    };
  }, [controlledHostTheme, mergedUi]);

  const chrome = useMemo(
    () => resolvePixelAgentChrome(mergedUi, hostTheme),
    [mergedUi, hostTheme]
  );

  const toggleHostTheme = useCallback(() => {
    const next: HostTheme = hostTheme === 'dark' ? 'light' : 'dark';
    if (onHostThemeChange) {
      onHostThemeChange(next);
      return;
    }
    setInternalHostTheme(next);
    applyHostThemeToDocument(next, mergedUi);
  }, [hostTheme, onHostThemeChange, mergedUi]);

  const toggleSettings = useCallback(() => {
    setSettingsOpen((open) => !open);
  }, []);

  return {
    chrome,
    rootAttributes: pixelAgentRootAttributes(chrome),
    hostTheme,
    toggleHostTheme,
    settingsOpen,
    setSettingsOpen,
    toggleSettings,
    uiSettings: mergedUi,
  };
}
