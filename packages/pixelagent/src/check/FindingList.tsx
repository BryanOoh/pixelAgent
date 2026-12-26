import { useEffect, useState, type ReactNode } from 'react';
import { GlassButton } from '../glass';

export interface FindingRow {
  /** Rendered as a heading above the first row that carries a new value. */
  section?: string;
  target: ReactNode;
  detail: ReactNode;
  /** Shown beside the element label on the page while the row is highlighted. */
  caption?: string;
  elements: Element[];
  note: string;
}

export const NO_ELEMENTS: Element[] = [];

interface FindingListProps {
  rows: FindingRow[];
  ariaLabel: string;
  empty: string;
  /** Receives the elements and caption of the hovered row, else of the last clicked one. */
  onHighlight: (elements: Element[], caption?: string) => void;
  onAdd: (row: FindingRow) => void;
}

/** Remount with a new `key` when `rows` is replaced: hover, pin and Added state are per run. */
export function FindingList({ rows, ariaLabel, empty, onHighlight, onAdd }: FindingListProps) {
  const [added, setAdded] = useState<ReadonlySet<number>>(new Set());
  const [hovered, setHovered] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);

  const active = hovered ?? pinned;
  const activeElements = active === null ? NO_ELEMENTS : rows[active].elements;
  const activeCaption = active === null ? undefined : rows[active].caption;

  useEffect(() => {
    onHighlight(activeElements, activeCaption);
    return () => onHighlight(NO_ELEMENTS);
  }, [activeElements, activeCaption, onHighlight]);

  return (
    <ul className="pa-session-list pa-check-list" aria-label={ariaLabel}>
      {rows.length === 0 && <li className="pa-session-empty">{empty}</li>}
      {rows.flatMap((row, index) => [
        row.section && row.section !== rows[index - 1]?.section && (
          <li key={row.section} className="pa-check-section">
            {row.section}
            <span>{rows.filter((other) => other.section === row.section).length}</span>
          </li>
        ),
        (
          <li
            key={index}
            className={active === index ? 'pa-check-row pa-check-row--active' : 'pa-check-row'}
            onMouseEnter={() => setHovered(index)}
            onMouseLeave={() => setHovered(null)}
            onFocus={() => setHovered(index)}
            onBlur={() => setHovered(null)}
            onClick={() => {
              setPinned(index);
              row.elements[0].scrollIntoView({ block: 'nearest' });
            }}
          >
            <div className="pa-check-main">
              <span className="pa-check-target">{row.target}</span>
              <span className="pa-check-detail">{row.detail}</span>
            </div>
            {row.elements.length > 1 && (
              <span className="pa-check-count" title={`${row.elements.length} elements`}>
                ×{row.elements.length}
              </span>
            )}
            <GlassButton
              className="pa-glass-btn--sm"
              disabled={added.has(index)}
              onClick={() => {
                onAdd(row);
                setAdded((prev) => new Set(prev).add(index));
              }}
            >
              {added.has(index) ? 'Added' : 'Add note'}
            </GlassButton>
          </li>
        ),
      ])}
    </ul>
  );
}
