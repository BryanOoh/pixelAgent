import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApplyPayload, ApplyVisualDiffResult } from '@pixelagent/shared';
import { submitApply, summarizeApply, applyStatus, applyStatusTone } from './submitApply';

const PAYLOAD: ApplyPayload = {
  schemaVersion: 1,
  elementSelector: 'button.cta',
  sourceFile: 'src/App.tsx',
  lineNumber: 12,
  targetScope: 'this-instance',
  state: 'normal',
  stylingSystem: 'inline',
  changes: [{ property: 'font-size', oldValue: '14px', newValue: '16px' }],
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('submitApply', () => {
  it('routes through onApply when provided (wins over endpoint)', async () => {
    const result: ApplyVisualDiffResult = {
      success: true,
      patchedFile: 'src/App.tsx',
      linesChanged: [12],
    };
    const onApply = vi.fn().mockResolvedValue(result);
    const transport = await submitApply(PAYLOAD, {
      onApply,
      applyEndpoint: '/__pixelagent/apply',
    });
    expect(onApply).toHaveBeenCalledWith(PAYLOAD);
    expect(transport).toEqual({ mode: 'mcp', result });
  });

  it('POSTs to applyEndpoint when set', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, patchedFile: 'src/App.tsx', linesChanged: [12] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const transport = await submitApply(PAYLOAD, { applyEndpoint: '/__pixelagent/apply' });

    expect(fetchMock).toHaveBeenCalledWith(
      '/__pixelagent/apply',
      expect.objectContaining({ method: 'POST' })
    );
    expect(transport.mode).toBe('mcp');
  });

  it('reports no transport when neither prop is set', async () => {
    expect(await submitApply(PAYLOAD)).toEqual({ mode: 'clipboard' });
  });

  it('reports error when endpoint fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('boom')));
    const transport = await submitApply(PAYLOAD, { applyEndpoint: '/__pixelagent/apply' });
    expect(transport).toEqual({ mode: 'error', message: 'boom' });
  });
});

const TWO: ApplyPayload = {
  ...PAYLOAD,
  stylingSystem: 'tailwind',
  changes: [
    { property: 'padding', oldValue: '16px', newValue: '24px' },
    { property: 'grid-column', oldValue: 'span 2', newValue: 'span 3' },
  ],
};
const ok = (extra: Partial<ApplyVisualDiffResult> = {}) => ({
  mode: 'mcp' as const,
  result: { success: true, patchedFile: 'src/App.tsx', linesChanged: [12], ...extra },
});

describe('summarizeApply', () => {
  it('counts every change as written when the patcher skipped none', () => {
    const summary = summarizeApply([{ payload: TWO, transport: ok() }]);
    expect(summary).toEqual({ written: 2, unwritten: [], notes: [] });
    expect(applyStatus(summary.written, 0)).toBe('Change applied');
  });

  it('keeps only the changes the patcher skipped, with a readable reason', () => {
    const { written, unwritten, notes } = summarizeApply([
      {
        payload: TWO,
        transport: ok({
          warnings: [
            'An inline style applies at every width, not only in @container (min-width: 560px)',
            'STYLING_AMBIGUOUS: No Tailwind variant for @container (min-width: 560px)',
          ],
          unwritten: [
            {
              property: 'grid-column',
              reason: 'STYLING_AMBIGUOUS: No Tailwind variant for @container (min-width: 560px)',
            },
          ],
        }),
      },
    ]);
    expect(written).toBe(1);
    expect(notes).toEqual([
      'An inline style applies at every width, not only in @container (min-width: 560px)',
    ]);
    expect(applyStatusTone(applyStatus(written, 1))).toBe('warning');
    expect(unwritten).toEqual([
      {
        ...TWO,
        changes: [
          {
            property: 'grid-column',
            oldValue: 'span 2',
            newValue: 'span 3',
            reason:
              "The project's styling has no clear place for this (No Tailwind variant for @container (min-width: 560px))",
          },
        ],
      },
    ]);
    expect(applyStatus(written, 1)).toBe('Applied 1. Copied 1 for your agent');
  });

  it('treats a failed request, a missing endpoint and an empty patch as nothing written', () => {
    const { written, unwritten } = summarizeApply([
      {
        payload: PAYLOAD,
        transport: { mode: 'error', message: 'SOURCE_NOT_FOUND: No source file in payload' },
      },
      { payload: PAYLOAD, transport: { mode: 'clipboard' } },
      { payload: PAYLOAD, transport: ok({ success: false, linesChanged: [] }) },
    ]);
    expect(written).toBe(0);
    expect(unwritten.map((edit) => edit.changes[0].reason)).toEqual([
      "Couldn't find this in the source (No source file in payload)",
      'No apply endpoint is connected',
      'Nothing changed in the source',
    ]);
    expect(applyStatus(written, 3)).toBe('Apply failed. Copied 3 for your agent');
    expect(applyStatusTone(applyStatus(written, 3))).toBe('error');
  });
});
