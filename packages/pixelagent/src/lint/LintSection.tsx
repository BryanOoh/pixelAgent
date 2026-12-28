import { useMemo, useState, type ReactNode } from 'react';
import {
  captureInlineStyles,
  restoreInlineStyles,
  type InlineStyleSnapshot,
  type StyleChange,
} from '@pixelagent/shared';
import { FindingList, type FindingRow } from '../check/FindingList';
import { parseCssColor } from '../edit/colorModel';
import { GlassButton } from '../glass';
import {
  describeTokens,
  displayValue,
  lintSiblings,
  lintTokens,
  siblingNote,
  tokenNote,
  type TokenFinding,
  type TokenKind,
} from './lintRules';
import { MAX_SCANNED, scanPage } from './scanPage';
import { readLintTokens } from './tokens';

const KIND_CHIPS: Array<[TokenKind, string]> = [
  ['color', 'Colour'],
  ['text', 'Text'],
  ['space', 'Spacing'],
  ['radius', 'Radius'],
];

function Value({ value, suggested }: { value: string; suggested?: boolean }) {
  return (
    <span className={suggested ? 'pa-check-value pa-check-value--suggested' : 'pa-check-value'}>
      {displayValue(value)}
    </span>
  );
}

function Change({ from, to }: { from: string; to: string }) {
  return (
    <>
      <Value value={from} />
      <span className="pa-check-arrow" aria-label="should be">
        →
      </span>
      <Value value={to} suggested />
    </>
  );
}

function Difference({ from, to }: { from: string; to: string }) {
  if (parseCssColor(from) && parseCssColor(to)) {
    return (
      <span
        className="pa-check-split"
        style={{
          background: `linear-gradient(90deg, ${from} calc(50% - 0.5px), rgba(0, 0, 0, 0.6) 0 calc(50% + 0.5px), ${to} 0)`,
        }}
      />
    );
  }
  const delta = Math.round((parseFloat(to) - parseFloat(from)) * 100) / 100;
  if (Number.isNaN(delta)) return <>≠</>;
  return (
    <>
      {delta > 0 ? '+' : '−'}
      {Math.abs(delta)}
    </>
  );
}

function runLint() {
  const tokens = readLintTokens();
  const scan = scanPage(document.body);
  return {
    counts: KIND_CHIPS.map(([kind, label]) => ({ label, count: tokens[kind].length })),
    measuring: describeTokens(tokens),
    tokenFindings: lintTokens(scan.samples, tokens),
    siblingFindings: lintSiblings(scan.siblings),
    capped: scan.capped,
  };
}

export interface LintFix {
  changes: Map<Element, StyleChange[]>;
  /** The inline styles the fix replaced, to put back on undo. */
  before: InlineStyleSnapshot[];
}

/** Fixes that are on the page and not yet sent, by finding. */
export type LintFixes = ReadonlyMap<string, LintFix>;

function fixKey(finding: TokenFinding<Element>): string {
  return `${finding.label}|${finding.value}|${finding.token.varName}`;
}

export interface LintSectionProps {
  onAddNote: (elements: Element[], note: string) => void;
  onHighlight: (elements: Element[], caption?: ReactNode) => void;
  /** Owned by the caller so fixes outlive this tab and the Check mode. */
  fixes: LintFixes;
  onFixesChange: (fixes: LintFixes) => void;
  /** Sends the fixes the way Edit mode sends its pending changes; the caller clears them. */
  onApply: () => Promise<{ applied: boolean }>;
  applyStatus: string | null;
  handoff?: boolean;
}

export function LintSection({
  onAddNote,
  onHighlight,
  fixes,
  onFixesChange,
  onApply,
  applyStatus,
  handoff,
}: LintSectionProps) {
  const [run, setRun] = useState(() => ({ id: 0, ...runLint() }));
  const rerun = () => setRun((prev) => ({ id: prev.id + 1, ...runLint() }));

  const toggleFix = (finding: TokenFinding<Element>) => {
    const key = fixKey(finding);
    const next = new Map(fixes);
    const existing = next.get(key);
    if (existing) {
      restoreInlineStyles(existing.before);
      next.delete(key);
    } else {
      const before: InlineStyleSnapshot[] = [];
      for (const [element, changes] of finding.changes) {
        const target = element as HTMLElement;
        before.push(...captureInlineStyles([target], changes.map((change) => change.property)));
        for (const change of changes) target.style.setProperty(change.property, change.newValue);
      }
      next.set(key, { changes: finding.changes, before });
    }
    onFixesChange(next);
  };

  const undoAll = () => {
    for (const fix of fixes.values()) restoreInlineStyles(fix.before);
    onFixesChange(new Map());
    rerun();
  };

  const applyFixes = async () => {
    if ((await onApply()).applied) rerun();
  };

  const rows = useMemo<FindingRow[]>(
    () => [
      ...run.tokenFindings.map((finding) => ({
        section: 'Close to a token',
        lead: <Difference from={finding.value} to={finding.token.value} />,
        done: fixes.has(fixKey(finding)),
        target: <Change from={finding.value} to={finding.token.value} />,
        detail: (
          <>
            {finding.label} <code>{finding.token.varName}</code>
          </>
        ),
        caption: (
          <>
            {finding.label} <Change from={finding.value} to={finding.token.value} />
          </>
        ),
        action: (
          <GlassButton
            className="pa-check-fix"
            title={`Set ${finding.label} to var(${finding.token.varName}) on the page`}
            aria-pressed={fixes.has(fixKey(finding))}
            onClick={() => toggleFix(finding)}
          >
            {fixes.has(fixKey(finding)) ? 'Undo' : 'Fix'}
          </GlassButton>
        ),
        elements: finding.elements,
        note: tokenNote(finding),
      })),
      ...run.siblingFindings.map((finding) => ({
        section: 'Siblings that disagree',
        lead: <Difference from={finding.value} to={finding.majority} />,
        target: <Change from={finding.value} to={finding.majority} />,
        detail: `${finding.label} differs from its siblings`,
        caption: (
          <>
            {finding.label} <Change from={finding.value} to={finding.majority} />
          </>
        ),
        elements: finding.elements,
        note: siblingNote(finding),
      })),
    ],
    [run, fixes]
  );

  return (
    <>
      <div className="pa-check-info">
        {run.counts.some(({ count }) => count > 0) ? (
          <ul className="pa-check-tokens" aria-label={run.measuring}>
            <li className="pa-check-tokens-label">Tokens</li>
            {run.counts.map(({ label, count }) => (
              <li key={label} className={count ? undefined : 'pa-check-token--none'}>
                {label} <b>{count || 'not checked'}</b>
              </li>
            ))}
          </ul>
        ) : (
          <p>{run.measuring}</p>
        )}
        <GlassButton variant="ghost" className="pa-glass-btn--sm" onClick={rerun}>
          Run again
        </GlassButton>
      </div>
      {run.capped && (
        <p className="pa-check-cap">Only the first {MAX_SCANNED} visible elements were checked.</p>
      )}

      <FindingList
        key={run.id}
        rows={rows}
        ariaLabel="Lint findings"
        empty="Nothing is close to a token without matching it, and siblings agree."
        allClear
        onHighlight={onHighlight}
        onAdd={(row) => onAddNote(row.elements, row.note)}
      />

      {(fixes.size > 0 || applyStatus) && (
        <div className="pa-check-footer">
          <p role="status">
            {applyStatus ?? (
              <>
                <b>{fixes.size}</b> {fixes.size === 1 ? 'fix' : 'fixes'} on the page
              </>
            )}
          </p>
          {fixes.size > 0 && (
            <>
              <GlassButton variant="ghost" onClick={undoAll}>
                Undo all
              </GlassButton>
              <GlassButton variant="glass-primary" onClick={applyFixes}>
                {handoff ? 'Copy handoff' : 'Apply'}
              </GlassButton>
            </>
          )}
        </div>
      )}
    </>
  );
}
