import { useMemo, useState } from 'react';
import { FindingList, type FindingRow } from '../check/FindingList';
import { GlassButton } from '../glass';
import {
  countElements,
  describeTokens,
  displayValue,
  lintSiblings,
  lintTokens,
  siblingNote,
  tokenNote,
} from './lintRules';
import { MAX_SCANNED, scanPage } from './scanPage';
import { readLintTokens } from './tokens';

function runLint() {
  const tokens = readLintTokens();
  const scan = scanPage(document.body);
  return {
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
        target: `${finding.label} ${finding.value} → ${finding.token.name} (${displayValue(finding.token.value)})`,
        detail: `Use ${finding.token.varName} · ${countElements(finding.elements.length)}`,
        elements: finding.elements,
        note: tokenNote(finding),
      })),
      ...run.siblingFindings.map((finding) => ({
        section: 'Siblings that disagree',
        target: `${finding.label} ${finding.value}`,
        detail: `Siblings use ${finding.majority} · ${countElements(finding.elements.length)}`,
        elements: finding.elements,
        note: siblingNote(finding),
      })),
    ],
    [run]
  );

  return (
    <>
      <div className="pa-check-info">
        <p>
          {run.measuring}
          {run.capped && ` Only the first ${MAX_SCANNED} visible elements were checked.`}
        </p>
        <GlassButton
          className="pa-glass-btn--sm"
          onClick={() => setRun((prev) => ({ id: prev.id + 1, ...runLint() }))}
        >
          Run again
        </GlassButton>
      </div>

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
