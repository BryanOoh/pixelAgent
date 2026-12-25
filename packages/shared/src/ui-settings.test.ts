import { describe, expect, it } from 'vitest';
import { hostThemeFromBackgrounds, resolvePixelAgentChrome } from './ui-settings.js';

describe('resolvePixelAgentChrome', () => {
  it('uses explicit chrome', () => {
    expect(resolvePixelAgentChrome({ chrome: 'dim', chromeMode: 'frost' }, 'dark')).toBe(
      'dim'
    );
  });

  it('auto picks dim on light host', () => {
    expect(resolvePixelAgentChrome({ chromeMode: 'auto' }, 'light')).toBe('dim');
    expect(resolvePixelAgentChrome({ chromeMode: 'auto' }, 'dark')).toBe('frost');
  });
});

// A host that sets no theme attribute is judged by what it actually paints.
describe('hostThemeFromBackgrounds', () => {
  const WHITE: [number, number, number, number] = [255, 255, 255, 1];
  const NEAR_BLACK: [number, number, number, number] = [10, 10, 12, 1];
  const CLEAR: [number, number, number, number] = [0, 0, 0, 0];

  it('reads the first painted background, innermost first', () => {
    expect(hostThemeFromBackgrounds([WHITE, NEAR_BLACK], false)).toBe('light');
    expect(hostThemeFromBackgrounds([NEAR_BLACK, WHITE], false)).toBe('dark');
    expect(hostThemeFromBackgrounds([CLEAR, WHITE], true)).toBe('light');
  });

  it('falls back to the browser canvas when nothing is painted', () => {
    expect(hostThemeFromBackgrounds([CLEAR, CLEAR], false)).toBe('light');
    expect(hostThemeFromBackgrounds([CLEAR, CLEAR], true)).toBe('dark');
  });
});
