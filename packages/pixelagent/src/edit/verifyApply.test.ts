/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StyleChange } from '@pixelagent/shared';
import { formatHandoff, type Handoff } from '@pixelagent/shared';
import { verifyPastedHandoff } from './useVerifyPastedHandoff';
import { compareStyleValue, verifyAfterApply, verifyEdits, type VerifyEdit } from './verifyApply';
import { springEasing } from './motion';

function mount(html: string): void {
  document.body.innerHTML = html;
}

function edit(
  elementSelector: string,
  changes: Array<[string, string]>,
  state: VerifyEdit['state'] = 'normal'
): VerifyEdit {
  return {
    elementSelector,
    state,
    changes: changes.map(
      ([property, newValue]): StyleChange => ({ property, oldValue: '', newValue })
    ),
  };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

it('matches timing the browser reads back in another notation, and catches one that is not there', () => {
  const computed = springEasing(0.3)
    .slice(7, -1)
    .split(', ')
    .map((stop, i) => `${stop} ${(i / 19) * 100}%`)
    .join(', ');
  const status = (property: string, asked: string, actual: string) =>
    compareStyleValue(property, asked, actual).status;
  expect(status('transition-timing-function', springEasing(0.3), `linear(${computed})`)).toBe('matched');
  expect(status('transition-timing-function', springEasing(0.3), 'ease-out')).toBe('mismatched');
  expect(status('transition-duration', '300ms, 1200ms', '0.3s, 1.2s')).toBe('matched');
  expect(status('animation-timing-function', 'cubic-bezier(0.2,0,0,1)', 'cubic-bezier(0.2, 0, 0, 1)')).toBe('matched');
});

describe('verifyEdits', () => {
  it('matches values that differ only in notation', () => {
    mount(
      `<button class="cta" style="padding: 16px; color: rgb(255, 0, 0); font-weight: 700; font-family: 'Inter', sans-serif; opacity: 0.5">Buy</button>`
    );
    const checks = verifyEdits([
      edit('.cta', [
        ['padding', '16px'],
        ['color', '#f00'],
        ['font-weight', 'bold'],
        ['font-family', 'Inter'],
        ['opacity', '0.5'],
        ['textContent', 'Buy'],
      ]),
    ]);
    expect(checks.map((c) => [c.property, c.status])).toEqual([
      ['padding', 'matched'],
      ['color', 'matched'],
      ['font-weight', 'matched'],
      ['font-family', 'matched'],
      ['opacity', 'matched'],
      ['textContent', 'matched'],
    ]);
  });

  it('reports the value the page really has when it differs', () => {
    mount(`<button class="cta" style="padding: 14px; color: rgba(0, 0, 0, 0.5)">Buy</button>`);
    const checks = verifyEdits([
      edit('.cta', [
        ['padding', '16px'],
        ['color', '#000000'],
        ['textContent', 'Buy now'],
      ]),
    ]);
    expect(checks).toMatchObject([
      { property: 'padding', asked: '16px', status: 'mismatched', actual: '14px' },
      { property: 'color', status: 'mismatched', actual: 'rgba(0, 0, 0, 0.5)' },
      { property: 'textContent', status: 'mismatched', actual: 'Buy' },
    ]);
  });

  it('allows half a pixel and no more', () => {
    mount(`<p class="a" style="font-size: 16.4px"></p><p class="b" style="font-size: 16.6px"></p>`);
    const checks = verifyEdits([
      edit('.a', [['font-size', '16px']]),
      edit('.b', [['font-size', '16px']]),
    ]);
    expect(checks.map((c) => c.status)).toEqual(['matched', 'mismatched']);
  });

  it('reads an asked var() token through the element', () => {
    mount(
      `<p class="a" style="--space-xl: 24px; padding-top: 24px"></p><p class="b" style="--space-xl: 24px; padding-top: 12px"></p>`
    );
    const checks = verifyEdits([
      edit('.a', [['padding-top', 'var(--space-xl)']]),
      edit('.b', [['padding-top', 'var(--space-xl)']]),
    ]);
    expect(checks.map((c) => c.status)).toEqual(['matched', 'mismatched']);
  });

  it('does not check what it cannot read', () => {
    mount(`<p class="a" style="width: 160px; color: red"></p>`);
    const checks = verifyEdits([
      edit('.gone', [['width', '10px']]),
      edit('.a', [['width', '10px']], 'hover'),
      edit('.a', [
        ['width', '10rem'],
        ['color', 'tomato'],
      ]),
    ]);
    expect(checks.map((c) => c.status)).toEqual([
      'not-checked',
      'not-checked',
      'not-checked',
      'not-checked',
    ]);
    expect(checks.map((c) => c.status === 'not-checked' && c.reason)).toEqual([
      'element not found',
      'state cannot be read from the page',
      expect.stringContaining('10rem'),
      expect.stringContaining('tomato'),
    ]);
  });

  it('fails an all-instances edit when one instance differs', () => {
    mount(
      `<li class="row" style="gap: 8px"></li><li class="row" style="gap: 4px"></li><li class="row" style="gap: 8px"></li>`
    );
    const [check] = verifyEdits([edit('.row', [['gap', '8px']])]);
    expect(check).toMatchObject({ status: 'mismatched', actual: '4px', elements: 3, failing: 1 });
  });
});

describe('verifyAfterApply', () => {
  it('never passes on a preview the panel left on the element', async () => {
    vi.useFakeTimers();
    mount(`<p class="a" style="padding: 16px"></p>`);
    const pending = verifyAfterApply([edit('.a', [['padding', '16px']])]);
    await vi.runAllTimersAsync();
    expect(await pending).toMatchObject([
      { status: 'not-checked', reason: 'the panel preview is still on the element' },
    ]);
  });

  it('keeps looking until the patched source has rendered', async () => {
    vi.useFakeTimers();
    mount(`<p class="a" style="padding: 8px"></p>`);
    const el = document.querySelector<HTMLElement>('.a')!;
    const pending = verifyAfterApply([edit('.a', [['padding', '16px']])]);
    setTimeout(() => el.style.setProperty('padding', '16px'), 450);
    await vi.runAllTimersAsync();
    expect(await pending).toMatchObject([{ status: 'matched' }]);
  });

  it('reports a mismatch once the wait is over', async () => {
    vi.useFakeTimers();
    mount(`<p class="a" style="padding: 8px"></p>`);
    const pending = verifyAfterApply([edit('.a', [['padding', '16px']])]);
    await vi.runAllTimersAsync();
    expect(await pending).toMatchObject([{ status: 'mismatched', actual: '8px' }]);
  });
});

describe('verifyPastedHandoff', () => {
  const handoff = (url: string): string =>
    formatHandoff({
      kind: 'pixelagent-handoff',
      schemaVersion: 1,
      url,
      viewport: { width: 1280, height: 800 },
      createdAt: 1,
      edits: [
        {
          ...edit('.a', [
            ['padding', '16px'],
            ['color', '#ff0000'],
          ]),
          tagName: 'p',
          sourceFile: null,
          lineNumber: null,
          targetScope: 'all-instances',
          stylingSystem: 'tailwind',
        },
      ],
      annotations: [],
    } satisfies Handoff);

  it('summarises a handoff for this page and lists what did not land', () => {
    mount(`<p class="a" style="padding: 16px; color: rgb(0, 0, 255)"></p>`);
    expect(verifyPastedHandoff(handoff('https://preview.example.com/'))).toEqual({
      message: 'Handoff: 1 of 2 did not match',
      detail: '.a color: asked #ff0000, got rgb(0, 0, 255)',
    });
  });

  it('names the page instead of reporting every element missing', () => {
    expect(verifyPastedHandoff(handoff('https://preview.example.com/pricing'))?.message).toBe(
      'Handoff verify failed: it is for /pricing, open that page'
    );
  });

  it('ignores other pastes and refuses a broken handoff', () => {
    expect(verifyPastedHandoff('padding: 16px;')).toBeNull();
    expect(verifyPastedHandoff('```json\n{"kind":"pixelagent-handoff"\n```')?.message).toMatch(
      /failed/
    );
  });
});
