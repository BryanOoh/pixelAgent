import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

export const SIZE_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
export type SizeHandle = (typeof SIZE_HANDLES)[number];

const MIN_SIZE = 8;
const SNAP = 4;
const COLUMNS = 12;
const FLUID_DISPLAYS = new Set(['block', 'flex', 'grid', 'list-item', 'flow-root']);
const REPLACED = 'img, video, canvas, svg, iframe, embed, object, input, select, textarea';

/** False where `width` and `height` do nothing: inline text boxes and boxes that draw nothing. */
export function canResize(element: Element): boolean {
  const display = getComputedStyle(element).display;
  if (display === 'contents' || display === 'none') return false;
  return display !== 'inline' || element.matches(REPLACED);
}

/** True when the box keeps its size with `axis` set to auto, so nothing fixes that size yet. */
function isAuto(element: HTMLElement, axis: 'width' | 'height'): boolean {
  if (element.style.getPropertyValue(axis)) return false;
  const before = element.getBoundingClientRect()[axis];
  const transition = element.style.transition;
  element.style.transition = 'none';
  element.style.setProperty(axis, 'auto');
  const same = Math.abs(element.getBoundingClientRect()[axis] - before) < 0.5;
  element.style.removeProperty(axis);
  element.style.transition = transition;
  return same;
}

function inFlexRow(element: Element): boolean {
  const cs = getComputedStyle(element);
  const parent = element.parentElement ? getComputedStyle(element.parentElement) : null;
  return (
    cs.position !== 'absolute' &&
    cs.position !== 'fixed' &&
    parent !== null &&
    /flex$/.test(parent.display) &&
    !parent.flexDirection?.startsWith('column')
  );
}

function contentWidth(element: Element): number {
  const cs = getComputedStyle(element);
  return element.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
}

/**
 * The element a drag resizes: the selection itself, or the flex item around
 * a picture that fills it, since the item is what the row lays out.
 */
// Note: only a replaced element filling an item of a flex row is lifted. Lift through plain wrappers too if those come up.
export function resizeTarget(element: Element): Element {
  const parent = element.parentElement;
  if (!parent || !element.matches(REPLACED) || !inFlexRow(parent)) return element;
  const fills = Math.abs(element.getBoundingClientRect().width - parent.getBoundingClientRect().width) < 1;
  return fills ? parent : element;
}

/**
 * `width` snapped to the nearest of twelve equal columns of a container
 * `container` px wide with `gap` px between columns, as a value that keeps
 * that share when the container changes width.
 */
export function columnSnap(
  width: number,
  container: number,
  gap: number
): { span: number; value: string } {
  const column = (container - gap * (COLUMNS - 1)) / COLUMNS;
  const span = Math.min(COLUMNS, Math.max(1, Math.round((width + gap) / (column + gap))));
  const percent = `${Number(((span / COLUMNS) * 100).toFixed(4))}%`;
  const less = Number(((gap * (COLUMNS - span)) / COLUMNS).toFixed(2));
  return { span, value: less ? `calc(${percent} - ${less}px)` : percent };
}

/** Which of the twelve columns a box `width` px wide, `left` px into the container, lies over. */
export function coveredColumns(
  left: number,
  width: number,
  container: number,
  gap: number
): boolean[] {
  const column = (container - gap * (COLUMNS - 1)) / COLUMNS;
  return Array.from({ length: COLUMNS }, (_, i) => {
    const centre = i * (column + gap) + column / 2;
    return centre > left && centre < left + width;
  });
}

/** The container's columns as drawn while a drag snaps to them, in viewport px. */
export interface ColumnGuide {
  left: number;
  top: number;
  width: number;
  height: number;
  gap: number;
  covered: boolean[];
}

/**
 * The property a drag on each axis writes, so the result is what the layout
 * already works with: `flex-basis` for the width of an item in a flex row,
 * `max-width` on a block that fills its container, `min-height` where the
 * content sets the height, and plain `width` / `height` where the element
 * already has a fixed size or is a replaced element.
 */
// Note: "fixed size" is read by setting the axis to auto and measuring, so a fixed height that equals the content height reads as auto. Read the matched rules if that misfires.
export function sizeProperties(element: Element): { width: string; height: string } {
  const el = element as HTMLElement;
  if (el.matches(REPLACED)) return { width: 'width', height: 'height' };
  const cs = getComputedStyle(el);
  const inFlow = cs.position !== 'absolute' && cs.position !== 'fixed';
  const flexItem = inFlexRow(el);
  const fluid =
    inFlow && !flexItem && !/left|right/.test(cs.float) && FLUID_DISPLAYS.has(cs.display);
  return {
    width: flexItem ? 'flex-basis' : fluid && isAuto(el, 'width') ? 'max-width' : 'width',
    height: isAuto(el, 'height') ? 'min-height' : 'height',
  };
}

/**
 * The size after dragging `handle` by (dx, dy) CSS px, rounded to `step`. Each handle moves its
 * own edges, so a west or north handle grows the element when dragged outward.
 * An axis the handle does not touch is null.
 */
export function draggedSize(
  start: { width: number; height: number },
  handle: SizeHandle,
  dx: number,
  dy: number,
  keepRatio: boolean,
  step = 1
): { width: number | null; height: number | null } {
  const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
  const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
  let width = start.width + sx * dx;
  let height = start.height + sy * dy;
  if (keepRatio && sx && sy) {
    const scale = Math.max(width / start.width, height / start.height);
    width = start.width * scale;
    height = start.height * scale;
  }
  const snapped = (size: number) => Math.max(MIN_SIZE, Math.round(size / step) * step);
  return { width: sx ? snapped(width) : null, height: sy ? snapped(height) : null };
}

interface Drag {
  target: Element;
  handle: SizeHandle;
  x: number;
  y: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  properties: { width: string; height: string };
  /** The container's content width and column gap, where the width snaps to columns. */
  columns: { width: number; gap: number } | null;
  /** True when the item grows to fill its row, which would override the flex-basis written. */
  grows: boolean;
  written: Record<string, string>;
  shown: Record<string, string>;
  /** How many columns the items on the target's line add up to, e.g. `12 / 12`. */
  row: string | null;
  onKey: (e: KeyboardEvent) => void;
}

/**
 * Handles on the selection outline that resize the element. Every change goes
 * through `updateProperties`, so it is an ordinary pending edit of the size
 * properties `sizeProperties` picks, and one drag is one undo step, which
 * Escape takes back. A width the container shares out (`flex-basis`,
 * `max-width`) snaps to twelve columns of that container; other sizes snap to
 * 4px. Alt drags by single pixels.
 */
export function useResizeHandles(
  selectedElement: Element | null,
  updateProperties: (changes: Record<string, string>, recordUndo?: boolean) => void,
  undo: () => void,
  onSelectElement: (element: Element) => void
) {
  const dragRef = useRef<Drag | null>(null);
  const undoRef = useRef(undo);
  undoRef.current = undo;
  const updateRef = useRef(updateProperties);
  updateRef.current = updateProperties;
  const [label, setLabel] = useState<string | null>(null);
  const [guide, setGuide] = useState<ColumnGuide | null>(null);

  // Note: the guide and the row total read viewport px against layout px, so they drift on a scaled container. Divide by the container's scale if that comes up.
  const showColumns = (drag: Drag) => {
    const container = drag.target.parentElement;
    if (!drag.columns || !container) return;
    const { width, gap } = drag.columns;
    const cs = getComputedStyle(container);
    const box = container.getBoundingClientRect();
    const own = drag.target.getBoundingClientRect();
    const left = box.left + container.clientLeft + (parseFloat(cs.paddingLeft) || 0);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    setGuide({
      left,
      top: box.top + container.clientTop + (parseFloat(cs.paddingTop) || 0),
      width,
      height: container.clientHeight - padY,
      gap,
      covered: coveredColumns(own.left - left, own.width, width, gap),
    });
    if (drag.properties.width !== 'flex-basis') return;
    const unit = (width - gap * (COLUMNS - 1)) / COLUMNS + gap;
    const total = Array.from(container.children)
      .map((child) => child.getBoundingClientRect())
      .filter((rect) => rect.bottom > own.top && rect.top < own.bottom)
      .reduce((sum, rect) => sum + (rect.width + gap) / unit, 0);
    drag.row = `${Number(total.toFixed(1))} / ${COLUMNS}`;
  };

  const move = (e: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = (e.clientX - drag.x) / drag.scaleX;
    const dy = (e.clientY - drag.y) / drag.scaleY;
    const size = draggedSize(drag, drag.handle, dx, dy, e.shiftKey, e.altKey ? 1 : SNAP);
    const moved = { width: dx !== 0 || e.shiftKey, height: dy !== 0 || e.shiftKey };
    const changes: Record<string, string> = {};
    for (const axis of ['width', 'height'] as const) {
      const px = size[axis];
      if (px === null) continue;
      const prop = drag.properties[axis];
      const snap =
        axis === 'width' && drag.columns && !e.altKey
          ? columnSnap(
              draggedSize(drag, drag.handle, dx, dy, e.shiftKey).width ?? px,
              drag.columns.width,
              drag.columns.gap
            )
          : null;
      const next = snap ? snap.value : `${px}px`;
      if (next === drag.written[prop]) continue;
      if (!moved[axis] && !(prop in drag.written)) continue;
      changes[prop] = next;
      drag.shown[prop] = snap ? `${snap.span} / ${COLUMNS}` : next;
      if (prop === 'flex-basis' && drag.grows) changes['flex-grow'] = '0';
    }
    if (Object.keys(changes).length === 0) return;
    updateRef.current(changes, Object.keys(drag.written).length === 0);
    Object.assign(drag.written, changes);
    showColumns(drag);
    setLabel(
      [...Object.entries(drag.shown), ...(drag.row ? [['row', drag.row]] : [])]
        .map(([prop, value]) => `${prop} ${value}`)
        .join(' · ')
    );
  };

  const end = () => {
    if (dragRef.current) window.removeEventListener('keydown', dragRef.current.onKey, true);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    dragRef.current = null;
    setLabel(null);
    setGuide(null);
  };

  const handleProps = (handle: SizeHandle) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !selectedElement) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const target = resizeTarget(selectedElement);
      if (target !== selectedElement) onSelectElement(target);
      const cs = getComputedStyle(target);
      const box = target.getBoundingClientRect();
      const { offsetWidth, offsetHeight } = target as HTMLElement;
      const properties = sizeProperties(target);
      const container = target.parentElement;
      const shared = properties.width !== 'width' && container ? contentWidth(container) : 0;
      const onKey = (key: KeyboardEvent) => {
        const drag = dragRef.current;
        if (key.key !== 'Escape' || !drag) return;
        key.stopImmediatePropagation();
        key.preventDefault();
        end();
        if (Object.keys(drag.written).length > 0) undoRef.current();
      };
      dragRef.current = {
        target,
        handle,
        x: e.clientX,
        y: e.clientY,
        width: parseFloat(cs.width),
        height: parseFloat(cs.height),
        scaleX: offsetWidth ? box.width / offsetWidth : 1,
        scaleY: offsetHeight ? box.height / offsetHeight : 1,
        properties,
        columns:
          shared > 0 && container
            ? {
                width: shared,
                gap:
                  properties.width === 'flex-basis'
                    ? parseFloat(getComputedStyle(container).columnGap) || 0
                    : 0,
              }
            : null,
        grows: parseFloat(cs.flexGrow) > 0,
        written: {},
        shown: {},
        row: null,
        onKey,
      };
      showColumns(dragRef.current);
      window.addEventListener('keydown', onKey, true);
      // The handle is redrawn when the drag moves the selection to the flex item, so the drag listens on the window.
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    },
  });

  return {
    handles: selectedElement && canResize(selectedElement) ? SIZE_HANDLES : [],
    handleProps,
    /** What the drag in progress has written, e.g. `flex-basis 5 / 12 · row 12 / 12`; null between drags. */
    label,
    /** The columns the drag in progress snaps to; null between drags and where it snaps to px. */
    guide,
  };
}
