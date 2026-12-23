/**
 * PixelAgent chrome / UI settings.
 * Add new optional fields here as features ship (density, labels, motion, etc.).
 */

/** Glass material on panels — `frost` on dark hosts, `dim` on bright hosts. */
export type PixelAgentChrome = 'frost' | 'dim';

export type PixelAgentChromeMode = 'auto' | 'frost' | 'dim';

export type HostTheme = 'light' | 'dark';

export interface PixelAgentUiSettings {
  /** Explicit chrome; overrides `chromeMode`. */
  chrome?: PixelAgentChrome;

  /**
   * Default `auto`: `dim` when host is light, `frost` when host is dark. The
   * host's theme comes from `hostThemeAttribute` when the page sets it, else
   * from the page's painted background.
   */
  chromeMode?: PixelAgentChromeMode;

  /** Host document theme attribute (default `data-theme`). */
  hostThemeAttribute?: string;
  hostThemeLightValue?: string;
  hostThemeDarkValue?: string;
}

export const DEFAULT_PIXEL_AGENT_UI_SETTINGS: Readonly<
  Required<
    Pick<
      PixelAgentUiSettings,
      'chromeMode' | 'hostThemeAttribute' | 'hostThemeLightValue' | 'hostThemeDarkValue'
    >
  >
> &
  PixelAgentUiSettings = {
  chromeMode: 'auto',
  hostThemeAttribute: 'data-theme',
  hostThemeLightValue: 'light',
  hostThemeDarkValue: 'dark',
};

export function readHostThemeFromDocument(
  settings?: PixelAgentUiSettings
): HostTheme | null {
  if (typeof document === 'undefined') return null;

  const merged = { ...DEFAULT_PIXEL_AGENT_UI_SETTINGS, ...settings };
  const value = document.documentElement.getAttribute(merged.hostThemeAttribute);
  if (value === merged.hostThemeLightValue) return 'light';
  if (value === merged.hostThemeDarkValue) return 'dark';
  return null;
}

export type Rgba = [r: number, g: number, b: number, a: number];

/**
 * Theme of a host that sets no theme attribute, from what it paints.
 * `backgrounds` runs innermost first (body, then html); the first one that is
 * mostly opaque decides. If nothing is painted the page shows the browser
 * canvas, which is white unless the page opted into a dark color scheme.
 */
export function hostThemeFromBackgrounds(backgrounds: Rgba[], canvasIsDark: boolean): HostTheme {
  for (const [r, g, b, a] of backgrounds) {
    if (a < 0.5) continue;
    return 0.299 * r + 0.587 * g + 0.114 * b > 128 ? 'light' : 'dark';
  }
  return canvasIsDark ? 'dark' : 'light';
}

let colorProbe: CanvasRenderingContext2D | null | undefined;

// Computed colors are not always rgb(): authors using oklch() or color() get
// those back verbatim. Painting one pixel lets the browser do the conversion.
function toRgba(cssColor: string): Rgba | null {
  if (colorProbe === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    colorProbe = canvas.getContext('2d', { willReadFrequently: true });
  }
  if (!colorProbe) return null;
  colorProbe.clearRect(0, 0, 1, 1);
  colorProbe.fillStyle = cssColor;
  colorProbe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = colorProbe.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a / 255];
}

export function detectHostThemeFromDocument(): HostTheme | null {
  if (typeof document === 'undefined' || !document.body) return null;

  const backgrounds = [document.body, document.documentElement]
    .map((el) => toRgba(getComputedStyle(el).backgroundColor))
    .filter((rgba): rgba is Rgba => rgba !== null);

  const scheme = getComputedStyle(document.documentElement).colorScheme;
  const canvasIsDark =
    scheme.includes('dark') &&
    (!scheme.includes('light') || window.matchMedia('(prefers-color-scheme: dark)').matches);

  return hostThemeFromBackgrounds(backgrounds, canvasIsDark);
}

export function applyHostThemeToDocument(
  theme: HostTheme,
  settings?: PixelAgentUiSettings
): void {
  if (typeof document === 'undefined') return;
  const merged = { ...DEFAULT_PIXEL_AGENT_UI_SETTINGS, ...settings };
  const attrValue = theme === 'light' ? merged.hostThemeLightValue : merged.hostThemeDarkValue;
  document.documentElement.setAttribute(merged.hostThemeAttribute, attrValue);
}

export function resolvePixelAgentChrome(
  settings: PixelAgentUiSettings | undefined,
  hostTheme: HostTheme
): PixelAgentChrome {
  const merged = { ...DEFAULT_PIXEL_AGENT_UI_SETTINGS, ...settings };

  if (merged.chrome === 'frost' || merged.chrome === 'dim') {
    return merged.chrome;
  }

  const mode = merged.chromeMode ?? 'auto';
  if (mode === 'frost') return 'frost';
  if (mode === 'dim') return 'dim';
  return hostTheme === 'light' ? 'dim' : 'frost';
}

export function pixelAgentRootAttributes(chrome: PixelAgentChrome): Record<string, string> {
  return { 'data-pa-chrome': chrome };
}
