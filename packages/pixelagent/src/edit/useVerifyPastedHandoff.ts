import { useEffect } from 'react';
import { parseHandoff } from '@pixelagent/shared';
import { summarizeChecks, verifyEdits } from './verifyApply';

export interface HandoffVerdict {
  message: string;
  detail?: string;
}

function pathOf(url: string): string | null {
  try {
    return new URL(url).pathname;
  } catch {
    return null;
  }
}

/**
 * Checks pasted Copy handoff text against the current page. Returns null for
 * text that does not claim to be a handoff, so ordinary pastes are left alone.
 * A handoff whose URL cannot be parsed is checked against the page as it is.
 */
export function verifyPastedHandoff(text: string): HandoffVerdict | null {
  if (!text.includes('pixelagent-handoff')) return null;
  const handoff = parseHandoff(text);
  if (!handoff) return { message: 'Handoff verify failed: not a valid handoff' };

  const path = pathOf(handoff.url);
  if (path !== null && path !== window.location.pathname) {
    return { message: `Handoff verify failed: it is for ${path}, open that page` };
  }

  const { total, mismatched, notChecked, detail } = summarizeChecks(verifyEdits(handoff.edits));
  if (total === 0) return { message: 'Handoff has no edits to verify' };
  if (mismatched > 0) {
    return { message: `Handoff: ${mismatched} of ${total} did not match`, detail };
  }
  if (notChecked > 0) {
    return {
      message: `Handoff: ${total - notChecked} of ${total} matched, ${notChecked} not checked`,
      detail,
    };
  }
  return { message: `Handoff verified: ${total} of ${total} matched` };
}

function isTyping(): boolean {
  const focused = document.activeElement;
  return (
    focused instanceof HTMLInputElement ||
    focused instanceof HTMLTextAreaElement ||
    focused instanceof HTMLSelectElement ||
    (focused instanceof HTMLElement && focused.isContentEditable)
  );
}

export function useVerifyPastedHandoff(
  enabled: boolean,
  onVerdict: (verdict: HandoffVerdict) => void
): void {
  useEffect(() => {
    if (!enabled) return;
    const handlePaste = (event: ClipboardEvent) => {
      if (isTyping()) return;
      const verdict = verifyPastedHandoff(event.clipboardData?.getData('text/plain') ?? '');
      if (verdict) onVerdict(verdict);
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [enabled, onVerdict]);
}
