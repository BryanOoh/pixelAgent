/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { parseTint } from './displacementMap';
import { attributeChanged } from './GlassSurface';

async function recordsFor(mutate: (el: HTMLElement) => void): Promise<MutationRecord[]> {
  const el = document.createElement('html');
  el.className = 'dark spin-cursor-on';
  el.setAttribute('data-theme', 'dark');
  const observer = new MutationObserver(() => {});
  observer.observe(el, { attributes: true, attributeOldValue: true, attributeFilter: ['class', 'data-theme'] });
  mutate(el);
  const records = observer.takeRecords();
  observer.disconnect();
  return records;
}

// Sites re-add classes that are already on <html> (a custom cursor does it on
// every pointermove). That still queues a record; it must not count as a theme
// change, or the WebGL glass re-snapshots the whole page per mouse move.
describe('attributeChanged', () => {
  it('ignores re-adding a class that is already present', async () => {
    const records = await recordsFor((el) => el.classList.add('spin-cursor-on'));
    expect(records.length).toBeGreaterThan(0);
    expect(attributeChanged(records)).toBe(false);
  });

  it('reports a real class or data-theme change', async () => {
    expect(attributeChanged(await recordsFor((el) => el.classList.remove('dark')))).toBe(true);
    expect(attributeChanged(await recordsFor((el) => el.setAttribute('data-theme', 'light')))).toBe(true);
  });
});

describe('parseTint', () => {
  it('reads the scrim colour and turns transparent into no tint', () => {
    expect(parseTint(' rgba(51, 102, 255, 0.8)')).toEqual([0.2, 0.4, 1, 0.8]);
    expect(parseTint('rgb(255, 0, 0)')).toEqual([1, 0, 0, 1]);
    expect(parseTint('transparent')).toEqual([0, 0, 0, 0]);
  });
});
