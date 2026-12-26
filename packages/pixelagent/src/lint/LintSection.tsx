import { useMemo, useState } from 'react';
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
      {parseCssColor(value) && <span className="pa-check-swatch" style={{ background: value }} />}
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

interface LintSectionProps {
  onAddNote: (elements: Element[], note: string) => void;
  onHighlight: (elements: Element[]) => void;
}

export function LintSection({ onAddNote, onHighlight }: LintSectionProps) {
  const [run, setRun] = useState(() => ({ id: 0, ...runLint() }));

  const rows = useMemo<FindingRow[]>(
    () => [
      ...run.tokenFindings.map((finding) => ({
        section: 'Close to a token',
        target: <Change from={finding.value} to={finding.token.value} />,
        detail: (
          <>
            {finding.label} · {finding.token.name} <code>{finding.token.varName}</code>
          </>
        ),
        caption: `${finding.label} ${finding.value} → ${displayValue(finding.token.value)}`,
        elements: finding.elements,
        note: tokenNote(finding),
      })),
      ...run.siblingFindings.map((finding) => ({
        section: 'Siblings that disagree',
        target: <Change from={finding.value} to={finding.majority} />,
        detail: `${finding.label} · differs from its siblings`,
        caption: `${finding.label} ${finding.value}, siblings ${finding.majority}`,
        elements: finding.elements,
        note: siblingNote(finding),
      })),
    ],
    [run]
  );

  return (
    <>
      <div className="pa-check-info">
        {run.counts.some(({ count }) => count > 0) ? (
          <ul className="pa-check-tokens" aria-label={run.measuring}>
            {run.counts.map(({ label, count }) => (
              <li key={label} className={count ? undefined : 'pa-check-token--none'}>
                {label} <b>{count || 'not checked'}</b>
              </li>
            ))}
          </ul>
        ) : (
          <p>{run.measuring}</p>
        )}
        <GlassButton
          className="pa-glass-btn--sm"
          onClick={() => setRun((prev) => ({ id: prev.id + 1, ...runLint() }))}
        >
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
        onHighlight={onHighlight}
        onAdd={(row) => onAddNote(row.elements, row.note)}
      />
    </>
  );
}
