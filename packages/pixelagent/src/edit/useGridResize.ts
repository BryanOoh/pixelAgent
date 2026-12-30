import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { flushSync } from 'react-dom';
import type { StyleChange } from '@pixelagent/shared';
import type { SizeHandle } from './useResizeHandles';
import {
  gridItemOf,
  placedSpan,
  readGridItem,
  rememberSpanLayout,
  spanForSize,
  trackAt,
  type GridAxis,
  type GridItem,
} from './gridResize';

const ARROWS: Record<string, { axis: 'column' | 'row'; step: number }> = {
  ArrowLeft: { axis: 'column', step: -1 },
  ArrowRight: { axis: 'column', step: 1 },
  ArrowUp: { axis: 'row', step: -1 },
  ArrowDown: { axis: 'row', step: 1 },
};

const AXES = ['column', 'row'] as const;

interface Placement {
  start: number;
  span: number;
}

/**
 * Handles on a grid item's corners and sides that change which grid tracks
 * the item around the selection covers. Using one selects that item, and
 * every change goes through `updateProperties`, so it is an ordinary pending
 * `grid-column` / `grid-row` edit. The right and bottom sides change the span
 * only. The left and top sides move the line the item starts on, which the
 * span alone cannot say, so they write that line for both axes and the item
 * stops being auto-placed.
 */
export function useGridResize(
  selectedElement: Element | null,
  values: Record<string, string>,
  pendingChanges: StyleChange[],
  updateProperties: (changes: Record<string, string>) => void,
  onSelect: (element: Element) => void
) {
  const grabRef = useRef<{ x: number; y: number } | null>(null);
  const target = selectedElement ? gridItemOf(selectedElement) : null;
  const item = target ? readGridItem(target) : null;

  const valueFor = (axis: 'column' | 'row', start: number | null, span: number): string => {
    const property = `grid-${axis}`;
    const original =
      pendingChanges.find((change) => change.property === property)?.oldValue ??
      values[property] ??
      '';
    const [from, to] = original.split(' / ');
    const line = /^\d+$/.test(from) ? Number(from) - 1 : null;
    if (line === start && placedSpan(from, to) === span) return original;
    return start === null ? `span ${span}` : `${start + 1} / span ${span}`;
  };

  const resize = (next: Record<'column' | 'row', Placement>, pin = false) => {
    const current = target && readGridItem(target);
    if (!current || target !== selectedElement) return;
    const moved = AXES.filter(
      (axis) => next[axis].start !== current[axis].start || next[axis].span !== current[axis].span
    );
    if (moved.length === 0) return;
    const changes: Record<string, string> = {};
    for (const axis of AXES) {
      const pinned = pin || current[axis].pinned;
      if (!moved.includes(axis) && pinned === current[axis].pinned) continue;
      changes[`grid-${axis}`] = valueFor(axis, pinned ? next[axis].start : null, next[axis].span);
    }
    rememberSpanLayout(target);
    updateProperties(changes);
  };
  const resizeRef = useRef(resize);
  resizeRef.current = resize;

  const selectTarget = () => {
    if (target && target !== selectedElement) flushSync(() => onSelect(target));
  };

  /** Where the axis stands after its far side (`1`), its near side (`-1`) or neither (`0`) is dragged to `at` viewport px. */
  const dragged = (axis: GridAxis, side: number, at: number): Placement => {
    if (side > 0) {
      const from = axis.origin + axis.tracks.slice(0, axis.start).reduce((sum, size) => sum + size + axis.gap, 0);
      return { start: axis.start, span: spanForSize(axis.tracks, axis.gap, axis.start, at - from, axis.max) };
    }
    if (side === 0) return { start: axis.start, span: axis.span };
    const end = axis.start + axis.span;
    const start = Math.min(end - 1, trackAt(axis.tracks, axis.gap, at - axis.origin));
    return { start, span: end - start };
  };

  const end = () => {
    grabRef.current = null;
  };

  const handleProps = (handle: SizeHandle) => {
    const sideX = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
    const sideY = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
    return {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0 || !target) return;
        e.preventDefault();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        const box = target.getBoundingClientRect();
        grabRef.current = {
          x: e.clientX - (sideX < 0 ? box.left : box.right),
          y: e.clientY - (sideY < 0 ? box.top : box.bottom),
        };
        selectTarget();
      },
      onPointerMove: (e: PointerEvent) => {
        const grab = grabRef.current;
        const current: GridItem | null = target && readGridItem(target);
        if (!grab || !current) return;
        resize(
          {
            column: dragged(current.column, sideX, e.clientX - grab.x),
            row: dragged(current.row, sideY, e.clientY - grab.y),
          },
          sideX < 0 || sideY < 0
        );
      },
      onPointerUp: end,
      onPointerCancel: end,
    };
  };

  return {
    /** The grid item the handles belong to, or null when the selection is not inside one. */
    target,
    spans: item ? { column: item.column.span, row: item.row.span } : null,
    handleProps,
    /** Arrow keys on the focused handle change the span. */
    onKeyDown: (e: KeyboardEvent) => {
      const arrow = ARROWS[e.key];
      const current = target && readGridItem(target);
      if (!arrow || !current) return;
      e.preventDefault();
      selectTarget();
      const { span, max } = current[arrow.axis];
      resizeRef.current({
        column: current.column,
        row: current.row,
        [arrow.axis]: { start: current[arrow.axis].start, span: Math.min(max, Math.max(1, span + arrow.step)) },
      });
    },
  };
}
