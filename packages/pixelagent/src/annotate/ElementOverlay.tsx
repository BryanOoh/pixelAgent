import { useEffect, useState, type ReactNode } from 'react';
import { getElementDisplayLabel } from '@pixelagent/shared';
import { ElementLabel } from '../ui/ElementLabel';

interface ElementOverlayProps {
  element: Element | null;
  selected: Element | null;
  multiSelected?: Element[];
  /** Which element was clicked (stronger ring when multiple are selected). */
  primarySelected?: Element | null;
  /** Appended to the tooltip, e.g. what a check found on these elements. */
  caption?: ReactNode;
  /** What several selected elements are called in the label. */
  countNoun?: string;
  /** Rendered inside the primary outline, e.g. a drag handle. */
  primaryAction?: ReactNode;
  /** Ring only on selected elements, so their own colours show untinted. */
  outlineOnly?: boolean;
  /** Names an element in the label; its React component's name by default. */
  labelOf?: (element: Element) => string;
}

const NO_ELEMENTS: Element[] = [];
const LABEL_HEIGHT = 28;
const ACTION_INSET = 6;
const ACTION_HEIGHT = 20;

function labelTop(rect: DOMRect): number {
  return Math.max(0, rect.top - LABEL_HEIGHT);
}

/** Offset inside the outline that keeps its controls on screen and clear of the label when the outline's top is scrolled away. */
function actionTop(rect: DOMRect): number {
  const visible = Math.max(ACTION_INSET, labelTop(rect) + LABEL_HEIGHT - rect.top);
  return Math.max(ACTION_INSET, Math.min(visible, rect.height - ACTION_HEIGHT - ACTION_INSET));
}

export function ElementOverlay({
  element,
  selected,
  multiSelected = NO_ELEMENTS,
  primarySelected = null,
  caption,
  countNoun = 'instances',
  primaryAction,
  outlineOnly = false,
  labelOf = getElementDisplayLabel,
}: ElementOverlayProps) {
  const [highlights, setHighlights] = useState<
    Array<{ rect: DOMRect; label: string; isSelected: boolean; isPrimary: boolean }>
  >([]);

  const primary = primarySelected ?? selected;

  useEffect(() => {
    const targets = new Map<Element, boolean>();
    const scopeMode = multiSelected.length > 0;

    if (element && !selected && !scopeMode) {
      targets.set(element, false);
    }
    if (selected) {
      targets.set(selected, true);
    }
    for (const el of multiSelected) {
      targets.set(el, true);
    }

    if (targets.size === 0) {
      setHighlights([]);
      return;
    }

    // Poll the rects each frame: an inline element never notifies a
    // ResizeObserver, so an edit to its font size, a font swap or a reflow
    // would leave the ring behind. State changes only when a rect moved.
    let last: string | null = null;
    let frame = 0;
    const tick = () => {
      const shown = Array.from(targets.entries()).filter(([el]) => el.isConnected);
      const rects = shown.map(([el]) => el.getBoundingClientRect());
      const key = rects.map((r) => `${r.left},${r.top},${r.width},${r.height}`).join('|');
      if (key !== last) {
        last = key;
        setHighlights(
          shown.map(([el, isSelected], i) => ({
            rect: rects[i],
            label: labelOf(el),
            isSelected,
            isPrimary: primary !== null && el === primary,
          }))
        );
      }
      frame = requestAnimationFrame(tick);
    };
    tick();

    return () => cancelAnimationFrame(frame);
  }, [element, selected, multiSelected, primary, labelOf]);

  if (highlights.length === 0) return null;

  const tooltipAnchor =
    highlights.find((h) => h.isPrimary) ?? highlights.find((h) => h.isSelected) ?? highlights[0];
  const selectedCount = highlights.filter((h) => h.isSelected).length;

  return (
    <>
      {highlights.map((item, index) => (
        <div
          key={`${item.label}-${index}`}
          className={[
            'pa-highlight',
            item.isSelected ? 'pa-highlight-selected' : '',
            item.isSelected && outlineOnly ? 'pa-highlight-outline' : '',
            item.isPrimary ? 'pa-highlight-primary' : '',
            item.isSelected && !item.isPrimary && selectedCount > 1
              ? 'pa-highlight-scope'
              : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{
            top: item.rect.top,
            left: item.rect.left,
            width: item.rect.width,
            height: item.rect.height,
            ...(item.isPrimary ? { '--pa-action-top': `${actionTop(item.rect)}px` } : null),
          }}
        >
          {item.isPrimary ? primaryAction : null}
        </div>
      ))}
      <div
        className="pa-tooltip"
        style={{
          top: labelTop(tooltipAnchor.rect),
          left: tooltipAnchor.rect.left,
        }}
      >
        {selectedCount > 1
          ? `${selectedCount} ${countNoun} · `
          : null}
        <ElementLabel label={tooltipAnchor.label} />
        {caption && <span className="pa-tooltip-caption">{caption}</span>}
      </div>
    </>
  );
}
