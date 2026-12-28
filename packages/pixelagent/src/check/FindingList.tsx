import { useEffect, useState, type ReactNode } from 'react';
import { IconApply, IconNote } from '../edit/EditActionIcons';
import { GlassButton } from '../glass';

export interface FindingRow {
  /** Rendered as a heading above the first row that carries a new value. */
  section?: string;
  /** A small picture of the difference, shown before the text. */
  lead?: ReactNode;
  /** The finding is already fixed on the page. */
  done?: boolean;
  /** A note for this finding already exists. */
  added?: boolean;
  target: ReactNode;
  detail: ReactNode;
  /** Shown beside the element label on the page while the row is highlighted. */
  caption?: ReactNode;
  /** A control of the row's own, placed before Add note. */
  action?: ReactNode;
  elements: Element[];
  note: string;
}

export const NO_ELEMENTS: Element[] = [];

interface FindingListProps {
  rows: FindingRow[];
  ariaLabel: string;
  empty: string;
  /** The empty list means the check ran and found nothing. */
  allClear?: boolean;
  /** Receives the elements and caption of the hovered row, else of the last clicked one. */
  onHighlight: (elements: Element[], caption?: ReactNode) => void;
  onAdd: (row: FindingRow) => void;
}

/** Remount with a new `key` when `rows` is replaced: hover, pin and Added state are per run. */
export function FindingList({
  rows,
  ariaLabel,
  empty,
  allClear,
  onHighlight,
  onAdd,
}: FindingListProps) {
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
      {rows.length === 0 && (
        <li className="pa-session-empty pa-check-empty">
          {allClear && (
            <span className="pa-check-lead pa-check-lead--clear" aria-hidden="true">
              <IconApply />
            </span>
          )}
          {empty}
        </li>
      )}
      {rows.flatMap((row, index) => {
        const noted = row.added || added.has(index);
        return [
        row.section && row.section !== rows[index - 1]?.section && (
          <li key={row.section} className="pa-check-section">
            {row.section}
            <span>{rows.filter((other) => other.section === row.section).length}</span>
          </li>
        ),
        (
          <li
            key={index}
            className={[
              'pa-check-row',
              active === index && 'pa-check-row--active',
              row.done && 'pa-check-row--done',
            ]
              .filter(Boolean)
              .join(' ')}
            onMouseEnter={() => setHovered(index)}
            onMouseLeave={() => setHovered(null)}
            onFocus={() => setHovered(index)}
            onBlur={() => setHovered(null)}
            onClick={() => {
              setPinned(index);
              row.elements[0].scrollIntoView({ block: 'nearest' });
            }}
          >
            {row.lead && (
              <span className="pa-check-lead" aria-hidden="true">
                {row.done ? <IconApply /> : row.lead}
              </span>
            )}
            <div className="pa-check-main">
              <span className="pa-check-target">
                {row.target}
                {row.elements.length > 1 && (
                  <span className="pa-check-count" title={`${row.elements.length} elements`}>
                    ×{row.elements.length}
                  </span>
                )}
              </span>
              <span className="pa-check-detail">{row.detail}</span>
            </div>
            {row.action}
            <GlassButton
              className="pa-check-icon-btn"
              title={noted ? 'Note added' : 'Add note'}
              aria-label={noted ? 'Note added' : 'Add note'}
              disabled={noted}
              onClick={() => {
                onAdd(row);
                setAdded((prev) => new Set(prev).add(index));
              }}
            >
              {noted ? <IconApply /> : <IconNote />}
            </GlassButton>
          </li>
        ),
        ];
      })}
    </ul>
  );
}
