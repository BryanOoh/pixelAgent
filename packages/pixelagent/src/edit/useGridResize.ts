import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { StyleChange } from '@pixelagent/shared';
import { placedSpan, readGridItem, spanForSize, type GridAxis } from './gridResize';

const ARROWS: Record<string, { axis: 'column' | 'row'; step: number }> = {
  ArrowLeft: { axis: 'column', step: -1 },
  ArrowRight: { axis: 'column', step: 1 },
  ArrowUp: { axis: 'row', step: -1 },
  ArrowDown: { axis: 'row', step: 1 },
};

/**
 * A corner handle that changes how many grid tracks the selected item spans.
 * Every change goes through `updateProperties`, so it is an ordinary pending
 * `grid-column` / `grid-row` edit.
 */
export function useGridResize(
  selectedElement: Element | null,
  values: Record<string, string>,
  pendingChanges: StyleChange[],
  updateProperties: (changes: Record<string, string>) => void
) {
  const grabRef = useRef<{ x: number; y: number } | null>(null);
  const item = selectedElement ? readGridItem(selectedElement) : null;

  const valueFor = (axis: 'column' | 'row', span: number): string => {
    const property = `grid-${axis}`;
    const original =
      pendingChanges.find((change) => change.property === property)?.oldValue ??
      values[property] ??
      '';
    const [start, end] = original.split(' / ');
    return placedSpan(start, end) === span ? original : `span ${span}`;
  };

  const resize = (spans: { column: number; row: number }) => {
    const current = selectedElement && readGridItem(selectedElement);
    if (!current) return;
    const changes: Record<string, string> = {};
    if (spans.column !== current.column.span) changes['grid-column'] = valueFor('column', spans.column);
    if (spans.row !== current.row.span) changes['grid-row'] = valueFor('row', spans.row);
    if (Object.keys(changes).length > 0) updateProperties(changes);
  };

  const dragged = (axis: GridAxis, size: number) =>
    spanForSize(axis.tracks, axis.gap, axis.start, size, axis.max);

  const end = () => {
    grabRef.current = null;
  };

  return {
    /** The selected item's spans, or null when it has no handle. */
    spans: item ? { column: item.column.span, row: item.row.span } : null,
    handleProps: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0 || !selectedElement) return;
        e.preventDefault();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        const box = selectedElement.getBoundingClientRect();
        grabRef.current = { x: e.clientX - box.right, y: e.clientY - box.bottom };
      },
      onPointerMove: (e: PointerEvent) => {
        const grab = grabRef.current;
        const current = selectedElement && readGridItem(selectedElement);
        if (!grab || !current) return;
        const box = selectedElement.getBoundingClientRect();
        resize({
          column: dragged(current.column, e.clientX - grab.x - box.left),
          row: dragged(current.row, e.clientY - grab.y - box.top),
        });
      },
      onPointerUp: end,
      onPointerCancel: end,
      onKeyDown: (e: KeyboardEvent) => {
        const arrow = ARROWS[e.key];
        const current = selectedElement && readGridItem(selectedElement);
        if (!arrow || !current) return;
        e.preventDefault();
        const { span, max } = current[arrow.axis];
        resize({
          column: current.column.span,
          row: current.row.span,
          [arrow.axis]: Math.min(max, Math.max(1, span + arrow.step)),
        });
      },
    },
  };
}
