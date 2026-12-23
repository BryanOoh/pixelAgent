import { useEffect, useState } from 'react';
import { GlassButton } from '../glass';

export interface FindingRow {
  /** Rendered as a heading above the first row that carries a new value. */
  section?: string;
  target: string;
  detail: string;
  elements: Element[];
  note: string;
}

export const NO_ELEMENTS: Element[] = [];

interface FindingListProps {
  rows: FindingRow[];
  ariaLabel: string;
  empty: string;
  /** Receives the elements of the hovered row, else of the last clicked one. */
  onHighlight: (elements: Element[]) => void;
  onAdd: (row: FindingRow) => void;
}

/** Remount with a new `key` when `rows` is replaced: hover, pin and Added state are per run. */
export function FindingList({ rows, ariaLabel, empty, onHighlight, onAdd }: FindingListProps) {
  const [added, setAdded] = useState<ReadonlySet<number>>(new Set());
  const [hovered, setHovered] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);

  const active = hovered ?? pinned;
  const activeElements = active === null ? NO_ELEMENTS : rows[active].elements;

  useEffect(() => {
    onHighlight(activeElements);
    return () => onHighlight(NO_ELEMENTS);
  }, [activeElements, onHighlight]);

  return (
    <ul className="pa-session-list" aria-label={ariaLabel}>
      {rows.length === 0 && <li className="pa-session-empty">{empty}</li>}
      {rows.flatMap((row, index) => [
        row.section && row.section !== rows[index - 1]?.section && (
          <li key={row.section} className="pa-check-section">
            {row.section}
          </li>
        ),
        (
          <li
            key={index}
            className={active === index ? 'pa-session-item pa-session-item--active' : 'pa-session-item'}
            onMouseEnter={() => setHovered(index)}
            onMouseLeave={() => setHovered(null)}
            onFocus={() => setHovered(index)}
            onBlur={() => setHovered(null)}
            onClick={() => {
              setPinned(index);
              row.elements[0].scrollIntoView({ block: 'nearest' });
            }}
          >
            <div className="pa-session-content">
              <span className="pa-session-target">{row.target}</span>
              <p className="pa-session-note">{row.detail}</p>
            </div>
            <div className="pa-session-item-actions">
              <GlassButton
                variant="glass-primary"
                className="pa-glass-btn--sm"
                disabled={added.has(index)}
                onClick={() => {
                  onAdd(row);
                  setAdded((prev) => new Set(prev).add(index));
                }}
              >
                {added.has(index) ? 'Added' : 'Add note'}
              </GlassButton>
            </div>
          </li>
        ),
      ])}
    </ul>
  );
}
