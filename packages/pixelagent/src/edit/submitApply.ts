import type { ApplyPayload, ApplyVisualDiffResult, UnwrittenEdit } from '@pixelagent/shared';

export type ApplyTransportResult =
  | { mode: 'mcp'; result: ApplyVisualDiffResult }
  | { mode: 'clipboard' }
  | { mode: 'error'; message: string };

export interface SubmitApplyOptions {
  applyEndpoint?: string;
  onApply?: (payload: ApplyPayload) => Promise<ApplyVisualDiffResult | null>;
}

export async function submitApply(
  payload: ApplyPayload,
  options: SubmitApplyOptions = {}
): Promise<ApplyTransportResult> {
  if (options.onApply) {
    try {
      const result = await options.onApply(payload);
      if (result) return { mode: 'mcp', result };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { mode: 'error', message };
    }
  }

  const endpoint = options.applyEndpoint;
  if (endpoint) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payload }),
      });
      const data = (await res.json()) as ApplyVisualDiffResult & { error?: string };
      if (!res.ok) {
        return { mode: 'error', message: data.error ?? res.statusText };
      }
      return { mode: 'mcp', result: data };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { mode: 'error', message };
    }
  }

  return { mode: 'clipboard' };
}

const REASONS: Record<string, string> = {
  SOURCE_NOT_FOUND: "Couldn't find this in the source",
  PATCH_CONFLICT: "The source isn't in the shape the patcher expected",
  STYLING_AMBIGUOUS: "The project's styling has no clear place for this",
};

function readableReason(raw: string): string {
  const [, code, detail] = /^([A-Z_]+): (.*)$/s.exec(raw) ?? [];
  return REASONS[code] ? `${REASONS[code]} (${detail})` : raw;
}

export interface ApplyAttempt {
  payload: ApplyPayload;
  transport: ApplyTransportResult;
}

export interface ApplySummary {
  written: number;
  unwritten: UnwrittenEdit[];
  /** What the patcher said about changes it did write, such as a width-specific change written for every width. */
  notes: string[];
}

export function summarizeApply(attempts: ApplyAttempt[]): ApplySummary {
  let written = 0;
  const unwritten: UnwrittenEdit[] = [];
  const notes: string[] = [];
  for (const { payload, transport } of attempts) {
    const reasonFor = (property: string): string | undefined => {
      if (transport.mode === 'error') return transport.message;
      if (transport.mode === 'clipboard') return 'No apply endpoint is connected';
      const skipped = transport.result.unwritten ?? [];
      if (skipped.length === 0 && !transport.result.success) return 'Nothing changed in the source';
      return skipped.find((change) => change.property === property)?.reason;
    };
    const changes = payload.changes.flatMap((change) => {
      const reason = reasonFor(change.property);
      return reason ? [{ ...change, reason: readableReason(reason) }] : [];
    });
    written += payload.changes.length - changes.length;
    if (changes.length > 0) unwritten.push({ ...payload, changes });
    if (transport.mode === 'mcp') {
      const skipped = transport.result.unwritten ?? [];
      notes.push(
        ...(transport.result.warnings ?? []).filter(
          (warning) => !skipped.some((change) => warning.includes(change.reason))
        )
      );
    }
  }
  return { written, unwritten, notes };
}

export function applyStatus(written: number, unwritten: number, copied = true): string {
  if (unwritten === 0) return 'Change applied';
  const rest = copied ? `Copied ${unwritten} for your agent` : `${unwritten} not applied`;
  return `${written > 0 ? `Applied ${written}` : 'Apply failed'}. ${rest}`;
}

export function applyStatusTone(status: string): 'success' | 'warning' | 'error' {
  if (/fail|not match/i.test(status)) return 'error';
  return /^Applied \d/.test(status) ? 'warning' : 'success';
}
