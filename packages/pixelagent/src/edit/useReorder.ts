import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { flushSync } from 'react-dom';
import {
  applyOrder,
  blockMoveTarget,
  edgePull,
  hitItem,
  itemRects,
  isIdentity,
  isStale,
  itemsHost,
  moveItem,
  nearestSlot,
  reorderTarget,
  restoreOrder,
  scrollItems,
  startBlockReorder,
  startItemReorder,
  startReorder,
  type ItemRect,
  type PendingReorder,
} from './reorder';

const SHIFT_MS = 160;
const SHIFT_EASING = 'cubic-bezier(0.2, 0, 0, 1)';
const EDGE_SCROLL_PX_PER_S = 450;
const FOLLOW_Z = 2147483000;

type PointerLike = Pick<
  globalThis.PointerEvent,
  'button' | 'pointerId' | 'clientX' | 'clientY' | 'preventDefault'
>;

interface DragState {
  pointerId: number;
  reorder: PendingReorder;
  childIndex: number;
  slots: Array<{ x: number; y: number }>;
  startOrder: number[];
  moved: boolean;
  target: HTMLElement;
  /** Pointer position inside the dragged item when it was grabbed. */
  grab: { x: number; y: number };
  /** Holds the item under the pointer without touching its inline styles; cancel() puts it back. */
  follow: Animation;
  offset: { x: number; y: number };
  /** Where the pointer was last seen, and its height when the drag began. */
  pointer: { x: number; y: number };
  startY: number;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function followKeyframe(offset: { x: number; y: number }): Keyframe {
  return { translate: `${offset.x}px ${offset.y}px`, zIndex: FOLLOW_Z };
}

function copyRegion(source: HTMLCanvasElement, rect: ItemRect): HTMLCanvasElement {
  const box = source.getBoundingClientRect();
  const scaleX = source.width / box.width;
  const scaleY = source.height / box.height;
  const copy = document.createElement('canvas');
  copy.width = Math.round(rect.width * scaleX);
  copy.height = Math.round(rect.height * scaleY);
  const context = copy.getContext('2d')!;
  if (rect.points) {
    context.beginPath();
    for (const [x, y] of rect.points) {
      context.lineTo((x - rect.left) * scaleX, (y - rect.top) * scaleY);
    }
    context.clip();
  }
  context.drawImage(
    source,
    (rect.left - box.left) * scaleX,
    (rect.top - box.top) * scaleY,
    copy.width,
    copy.height,
    0,
    0,
    copy.width,
    copy.height
  );
  return copy;
}

function slideFromPreviousSpot(elements: HTMLElement[], before: DOMRect[]): Animation[] {
  if (prefersReducedMotion()) return [];
  return elements.flatMap((element, index) => {
    const after = element.getBoundingClientRect();
    const dx = before[index].left - after.left;
    const dy = before[index].top - after.top;
    if (dx === 0 && dy === 0) return [];
    return [
      element.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
        { duration: SHIFT_MS, easing: SHIFT_EASING }
      ),
    ];
  });
}

export function useReorder(
  selectedElement: Element | null,
  enabled: boolean,
  pushUndo: (revert: () => void) => void,
  onSelect: (element: Element) => void
) {
  const pendingRef = useRef(new Map<Element, PendingReorder>());
  const dragRef = useRef<DragState | null>(null);
  const [, setLayoutVersion] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isHandleHovered, setIsHandleHovered] = useState(false);
  const bump = useCallback(() => setLayoutVersion((v) => v + 1), []);

  const host = enabled && selectedElement ? itemsHost(selectedElement) : null;
  const target = enabled && selectedElement && !host ? reorderTarget(selectedElement) : null;
  const block = enabled && selectedElement && !host ? blockMoveTarget(selectedElement) : null;
  const itemDragRef = useRef<{
    pointerId: number;
    reorder: PendingReorder;
    childIndex: number;
    startOrder: number[];
    /** The item's pixels as drawn when it was grabbed, and where in it the pointer was. */
    picture: { canvas: HTMLCanvasElement; rect: ItemRect; grab: { x: number; y: number } } | null;
  } | null>(null);
  const [ghost, setGhost] = useState<{
    canvas: HTMLCanvasElement;
    style: ItemRect;
    isSettling: boolean;
  } | null>(null);

  const reorderFor = useCallback((parent: Element, start = startReorder): PendingReorder => {
    const existing = pendingRef.current.get(parent);
    if (existing && !isStale(existing)) return existing;
    if (existing) {
      restoreOrder(existing);
      pendingRef.current.delete(parent);
    }
    return start(parent);
  }, []);

  const setOrder = useCallback(
    (reorder: PendingReorder, order: number[]) => {
      reorder.order = order;
      if (isIdentity(order)) {
        restoreOrder(reorder);
        pendingRef.current.delete(reorder.parent);
      } else {
        applyOrder(reorder);
        pendingRef.current.set(reorder.parent, reorder);
      }
      bump();
    },
    [bump]
  );

  const place = useCallback(
    (
      reorder: PendingReorder,
      childIndex: number,
      position: number,
      record: boolean,
      /** Scroll the page with the moved child so it stays where it was on screen. */
      pin = false
    ): boolean => {
      const from = reorder.order.indexOf(childIndex);
      if (position === from) return false;
      const previous = reorder.order;
      if (record) pushUndo(() => setOrder(reorder, previous));
      const moved = reorder.children[childIndex];
      const slid = pin ? reorder.children : reorder.children.filter((child) => child !== moved);
      const before = slid.map((el) => el.getBoundingClientRect());
      setOrder(reorder, moveItem(previous, from, position));
      if (pin) {
        const top = before[childIndex].top;
        const drift = moved.getBoundingClientRect().top - top;
        if (drift !== 0) window.scrollBy({ top: drift, behavior: 'instant' });
        // Note: pins against the window only; a child of a nested scroller, or one the page end stops short, slides and is scrolled into view.
        if (Math.abs(moved.getBoundingClientRect().top - top) > 1) moved.scrollIntoView?.({ block: 'nearest' });
      }
      const animations = slideFromPreviousSpot(slid, before);
      if (animations.length > 0) {
        void Promise.allSettled(animations.map((a) => a.finished)).then(bump);
      }
      return true;
    },
    [bump, pushUndo, setOrder]
  );

  const recordMove = useCallback(
    (reorder: PendingReorder, startOrder: number[]) => {
      if (reorder.order.every((childIndex, position) => childIndex === startOrder[position])) return;
      pushUndo(() => setOrder(reorder, startOrder));
    },
    [pushUndo, setOrder]
  );

  const begin = useCallback(
    (item: HTMLElement, e: PointerLike, start = startReorder) => {
      if (e.button !== 0 || !item.parentElement) return;
      const reorder = reorderFor(item.parentElement, start);
      const grabbed = item.getBoundingClientRect();
      const offset = { x: 0, y: 0 };
      dragRef.current = {
        target: item,
        grab: { x: e.clientX - grabbed.left, y: e.clientY - grabbed.top },
        follow: item.animate([followKeyframe(offset)], { duration: 0, fill: 'forwards' }),
        offset,
        pointer: { x: e.clientX, y: e.clientY },
        startY: e.clientY,
        pointerId: e.pointerId,
        reorder,
        childIndex: reorder.children.indexOf(item),
        slots: reorder.order.map((childIndex) => {
          const rect = reorder.children[childIndex].getBoundingClientRect();
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        }),
        startOrder: reorder.order,
        moved: false,
      };
      setIsDragging(true);
      e.preventDefault();
    },
    [reorderFor]
  );

  const onPointerMove = useCallback(
    (e: Pick<PointerLike, 'pointerId' | 'clientX' | 'clientY'>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      drag.pointer = { x: e.clientX, y: e.clientY };
      const isBlock = drag.reorder.movesNodes === true;
      const left = e.clientX - drag.grab.x;
      const top = e.clientY - drag.grab.y;
      const size = drag.target.getBoundingClientRect();
      const slot = isBlock
        ? drag.reorder.children.filter((child) => {
            const rect = child.getBoundingClientRect();
            return child !== drag.target && rect.top + rect.height / 2 < e.clientY;
          }).length
        : nearestSlot({ x: left + size.width / 2, y: top + size.height / 2 }, drag.slots);
      if (place(drag.reorder, drag.childIndex, slot, false)) drag.moved = true;
      const shown = drag.target.getBoundingClientRect();
      drag.offset = {
        x: isBlock ? 0 : left - (shown.left - drag.offset.x),
        y: top - (shown.top - drag.offset.y),
      };
      (drag.follow.effect as KeyframeEffect).setKeyframes([followKeyframe(drag.offset)]);
      bump();
    },
    [place, bump]
  );

  const onPointerUp = useCallback(
    (e: PointerLike) => {
      const drag = dragRef.current;
      if (drag?.pointerId !== e.pointerId) return;
      dragRef.current = null;
      setIsDragging(false);
      drag.follow.cancel();
      recordMove(drag.reorder, drag.startOrder);
      if (drag.moved) {
        const swallowClick = (click: Event) => click.stopImmediatePropagation();
        window.addEventListener('click', swallowClick, true);
        setTimeout(() => window.removeEventListener('click', swallowClick, true));
      }
      if (prefersReducedMotion()) {
        bump();
        return;
      }
      const settle = drag.target.animate(
        [followKeyframe(drag.offset), followKeyframe({ x: 0, y: 0 })],
        { duration: SHIFT_MS, easing: SHIFT_EASING }
      );
      const track = () => {
        bump();
        if (settle.playState === 'running') requestAnimationFrame(track);
      };
      track();
    },
    [bump, recordMove]
  );

  const cancelDrag = useCallback((): boolean => {
    const drag = dragRef.current;
    const itemDrag = itemDragRef.current;
    if (drag) {
      drag.follow.cancel();
      setOrder(drag.reorder, drag.startOrder);
    }
    if (itemDrag) {
      setOrder(itemDrag.reorder, itemDrag.startOrder);
      setGhost(null);
    }
    dragRef.current = null;
    itemDragRef.current = null;
    setIsDragging(false);
    return Boolean(drag || itemDrag);
  }, [setOrder]);

  const moveBlock = useCallback(
    (step: -1 | 1): boolean => {
      if (!block?.parentElement) return false;
      const reorder = reorderFor(block.parentElement, startBlockReorder);
      const childIndex = reorder.children.indexOf(block);
      const position = reorder.order.indexOf(childIndex) + step;
      if (position >= 0 && position < reorder.order.length) {
        place(reorder, childIndex, position, true, true);
      }
      return true;
    },
    [block, reorderFor, place]
  );

  const [rects, setRects] = useState<Array<ItemRect | null> | null>(null);
  const [selectedItem, setSelectedItem] = useState<number | null>(null);
  const placeRef = useRef(place);
  placeRef.current = place;
  const dragHandlersRef = useRef({ begin, onPointerMove, onPointerUp, recordMove, cancelDrag, moveBlock });
  dragHandlersRef.current = { begin, onPointerMove, onPointerUp, recordMove, cancelDrag, moveBlock };

  useEffect(() => {
    const onMove = (e: globalThis.PointerEvent) => dragHandlersRef.current.onPointerMove(e);
    const onUp = (e: globalThis.PointerEvent) => dragHandlersRef.current.onPointerUp(e);
    const onKey = (e: globalThis.KeyboardEvent) => {
      const step = !e.altKey ? 0 : e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      const field = e.composedPath()[0];
      const typing =
        field instanceof HTMLElement &&
        (field.matches('input, textarea, select') || field.isContentEditable);
      const handled =
        step !== 0 && !typing
          ? dragHandlersRef.current.moveBlock(step)
          : e.key === 'Escape' && dragHandlersRef.current.cancelDrag();
      if (!handled) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);

  useEffect(() => {
    if (!isDragging || !dragRef.current?.reorder.movesNodes) return;
    let previous = performance.now();
    let frame = requestAnimationFrame(function scrollAtEdge(now) {
      const drag = dragRef.current;
      if (!drag) return;
      const pull = edgePull(drag.pointer.y, drag.startY, 0, window.innerHeight);
      if (pull !== 0) {
        window.scrollBy({ top: (pull * EDGE_SCROLL_PX_PER_S * (now - previous)) / 1000, behavior: 'instant' });
        dragHandlersRef.current.onPointerMove({
          pointerId: drag.pointerId,
          clientX: drag.pointer.x,
          clientY: drag.pointer.y,
        });
      }
      previous = now;
      frame = requestAnimationFrame(scrollAtEdge);
    });
    return () => cancelAnimationFrame(frame);
  }, [isDragging]);

  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const row = target?.parentElement ?? null;
  useEffect(() => {
    if (!row) return;
    const onDown = (e: globalThis.PointerEvent) => {
      if (e.altKey) return;
      const item = reorderFor(row).children.find((child) => child.contains(e.target as Node));
      if (!item) return;
      flushSync(() => onSelectRef.current(e.target as Element));
      dragHandlersRef.current.begin(item, e);
    };
    const noNativeDrag = (e: Event) => e.preventDefault();
    const noScroll = (e: TouchEvent) => {
      if (reorderFor(row).children.some((child) => child.contains(e.target as Node))) e.preventDefault();
    };
    row.addEventListener('pointerdown', onDown, true);
    row.addEventListener('dragstart', noNativeDrag);
    row.addEventListener('touchstart', noScroll, { passive: false });
    return () => {
      row.removeEventListener('pointerdown', onDown, true);
      row.removeEventListener('dragstart', noNativeDrag);
      row.removeEventListener('touchstart', noScroll);
    };
  }, [row, reorderFor]);

  const beginItem = useCallback(
    (childIndex: number, pointerId: number) => {
      if (!host) return;
      const reorder = reorderFor(host, startItemReorder);
      itemDragRef.current = {
        pointerId,
        reorder,
        childIndex,
        startOrder: reorder.order,
        picture: null,
      };
      setSelectedItem(childIndex);
      setIsDragging(true);
    },
    [host, reorderFor]
  );

  useEffect(() => {
    if (!host) return;
    const onDown = (e: globalThis.PointerEvent) => {
      if (e.button !== 0 || e.altKey) return;
      const reorder = reorderFor(host, startItemReorder);
      const position = hitItem(reorder, e.clientX, e.clientY);
      if (position === null) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      beginItem(reorder.order[position], e.pointerId);
      host.setPointerCapture(e.pointerId);
    };
    let frame = 0;
    let lastFrame = performance.now();
    let shownRects = 'null';
    let pointer = { x: 0, y: 0 };
    const trackPointer = (e: globalThis.PointerEvent) => {
      if ((itemDragRef.current?.pointerId ?? e.pointerId) !== e.pointerId) return;
      pointer = { x: e.clientX, y: e.clientY };
    };
    const follow = () => {
      const drag = itemDragRef.current;
      if (!drag) return;
      let position = hitItem(drag.reorder, pointer.x, pointer.y);
      if (drag.picture) {
        const { canvas, rect, grab } = drag.picture;
        const style = {
          left: pointer.x - grab.x,
          top: pointer.y - grab.y,
          width: rect.width,
          height: rect.height,
        };
        setGhost({ canvas, style, isSettling: false });
        const slots = (itemRects(host) ?? []).flatMap((slot, index) =>
          slot ? [{ index, x: slot.left + slot.width / 2, y: slot.top + slot.height / 2 }] : []
        );
        if (slots.length > 0) {
          const centre = { x: style.left + rect.width / 2, y: style.top + rect.height / 2 };
          position = slots[nearestSlot(centre, slots)].index;
        }
      }
      if (position === null) return;
      placeRef.current(drag.reorder, drag.childIndex, position, false);
    };
    const onMove = (e: globalThis.PointerEvent) => {
      if (itemDragRef.current?.pointerId === e.pointerId) follow();
    };
    const scrollAtEdge = (seconds: number) => {
      const picture = itemDragRef.current?.picture;
      if (!picture) return;
      const box = host.getBoundingClientRect();
      const pull = edgePull(
        pointer.x,
        picture.rect.left + picture.grab.x,
        Math.max(box.left, 0),
        Math.min(box.right, window.innerWidth)
      );
      if (pull === 0) return;
      scrollItems(host, pull * EDGE_SCROLL_PX_PER_S * seconds);
      follow();
    };
    const onUp = (e: globalThis.PointerEvent) => {
      if (itemDragRef.current?.pointerId !== e.pointerId) return;
      const drag = itemDragRef.current;
      itemDragRef.current = null;
      setIsDragging(false);
      dragHandlersRef.current.recordMove(drag.reorder, drag.startOrder);
      const canvas = drag.picture?.canvas;
      const home = itemRects(host)?.[drag.reorder.order.indexOf(drag.childIndex)];
      setGhost((shown) => {
        if (!shown || !home) return null;
        const { left, top, width, height } = home;
        return { ...shown, style: { left, top, width, height }, isSettling: true };
      });
      setTimeout(() => setGhost((shown) => (shown?.canvas === canvas ? null : shown)), SHIFT_MS);
    };
    const measure = () => {
      frame = requestAnimationFrame(measure);
      const next = itemRects(host);
      const drag = itemDragRef.current;
      const source = host instanceof HTMLCanvasElement ? host : host.querySelector('canvas');
      const rect = drag && next?.[drag.reorder.order.indexOf(drag.childIndex)];
      if (drag && !drag.picture && rect && source) {
        drag.picture = {
          canvas: copyRegion(source, rect),
          rect,
          grab: { x: pointer.x - rect.left, y: pointer.y - rect.top },
        };
      }
      const drawn = JSON.stringify(next);
      if (drawn !== shownRects) flushSync(() => setRects(next));
      shownRects = drawn;
      const now = performance.now();
      scrollAtEdge(Math.min(now - lastFrame, 50) / 1000);
      lastFrame = now;
    };
    frame = requestAnimationFrame(measure);
    const noScroll = (e: TouchEvent) => {
      const touch = e.touches[0];
      const reorder = reorderFor(host, startItemReorder);
      if (touch && hitItem(reorder, touch.clientX, touch.clientY) !== null) e.preventDefault();
    };
    host.addEventListener('touchstart', noScroll, { passive: false });
    host.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerdown', trackPointer, true);
    window.addEventListener('pointermove', trackPointer, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    return () => {
      cancelAnimationFrame(frame);
      setRects(null);
      setSelectedItem(null);
      setGhost(null);
      host.removeEventListener('touchstart', noScroll);
      host.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerdown', trackPointer, true);
      window.removeEventListener('pointermove', trackPointer, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      itemDragRef.current = null;
    };
  }, [host, reorderFor, beginItem]);

  const onItemKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      if (step === 0 || !host || selectedItem === null) return;
      e.preventDefault();
      const reorder = reorderFor(host, startItemReorder);
      const position = reorder.order.indexOf(selectedItem) + step;
      if (position < 0 || position >= reorder.order.length) return;
      place(reorder, selectedItem, position, true);
    },
    [host, selectedItem, reorderFor, place]
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const step =
        e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : e.key === 'ArrowRight' || e.key === 'ArrowDown'
            ? 1
            : 0;
      if (step === 0 || !target?.parentElement) return;
      e.preventDefault();
      const reorder = reorderFor(target.parentElement);
      const childIndex = reorder.children.indexOf(target);
      const position = reorder.order.indexOf(childIndex) + step;
      if (position < 0 || position >= reorder.order.length) return;
      place(reorder, childIndex, position, true);
    },
    [target, reorderFor, place]
  );

  const reset = useCallback(() => {
    for (const reorder of pendingRef.current.values()) restoreOrder(reorder);
    pendingRef.current.clear();
    bump();
  }, [bump]);

  useEffect(() => {
    const pending = pendingRef.current;
    return () => {
      dragRef.current?.follow.cancel();
      for (const reorder of pending.values()) restoreOrder(reorder);
    };
  }, []);

  const shownItems = host ? (pendingRef.current.get(host) ?? startItemReorder(host)) : null;
  const items = (rects ?? []).flatMap((rect, position) => {
    const index = shownItems?.order[position] ?? position;
    return rect
      ? [
          {
            rect,
            position,
            label: shownItems?.labels?.[index] ?? '',
            isSelected: index === selectedItem,
          },
        ]
      : [];
  });
  const pressedItem = items.find((item) => item.isSelected) ?? null;
  const moving = dragRef.current?.target ?? (isHandleHovered ? target : null);
  const pending = Array.from(pendingRef.current.values()).filter((r) => !isStale(r));

  return {
    canReorder: target !== null,
    /** The ancestor a drag moves, while the handle is hovered or dragged and it is not the selection itself. */
    movingAncestor: moving !== selectedElement ? moving : null,
    /** The self-drawn items of the selected component that are in view, when it says where they are. */
    items,
    pressedItem,
    /** A copy of the dragged self-drawn item, placed under the pointer. */
    ghost,
    itemHandleProps: {
      onPointerDown: (e: PointerEvent) => {
        if (e.button !== 0 || selectedItem === null) return;
        e.preventDefault();
        (e.currentTarget as HTMLElement).focus();
        beginItem(selectedItem, e.pointerId);
      },
      onKeyDown: onItemKeyDown,
    },
    isDragging,
    /** Moves the selected block one place up (-1) or down (1) among its siblings; null when it cannot move as a block. */
    blockMove: block
      ? {
          canMoveUp: block.previousElementSibling !== null,
          canMoveDown: block.nextElementSibling !== null,
          move: moveBlock,
          dragProps: {
            onPointerDown: (e: PointerEvent) => begin(block, e, startBlockReorder),
          },
        }
      : null,
    pending,
    reset,
    handleProps: {
      onPointerDown: (e: PointerEvent) => {
        (e.currentTarget as HTMLElement).focus();
        if (target) begin(target, e);
      },
      onPointerEnter: () => setIsHandleHovered(true),
      onPointerLeave: () => setIsHandleHovered(false),
      onKeyDown,
    },
  };
}
