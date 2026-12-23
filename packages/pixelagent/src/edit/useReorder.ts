import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import {
  applyOrder,
  isIdentity,
  isStale,
  moveItem,
  nearestSlot,
  reorderTarget,
  restoreOrder,
  startReorder,
  type PendingReorder,
} from './reorder';

const SHIFT_MS = 160;

interface DragState {
  pointerId: number;
  reorder: PendingReorder;
  childIndex: number;
  slots: Array<{ x: number; y: number }>;
}

function slideFromPreviousSpot(elements: HTMLElement[], before: DOMRect[]): Animation[] {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return [];
  return elements.flatMap((element, index) => {
    const after = element.getBoundingClientRect();
    const dx = before[index].left - after.left;
    const dy = before[index].top - after.top;
    if (dx === 0 && dy === 0) return [];
    return [
      element.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
        { duration: SHIFT_MS, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
      ),
    ];
  });
}

export function useReorder(selectedElement: Element | null, enabled: boolean) {
  const pendingRef = useRef(new Map<Element, PendingReorder>());
  const dragRef = useRef<DragState | null>(null);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const bump = useCallback(() => setLayoutVersion((v) => v + 1), []);

  const target = enabled && selectedElement ? reorderTarget(selectedElement) : null;

  const reorderFor = useCallback((parent: Element): PendingReorder => {
    const existing = pendingRef.current.get(parent);
    if (existing && !isStale(existing)) return existing;
    if (existing) {
      restoreOrder(existing);
      pendingRef.current.delete(parent);
    }
    return startReorder(parent);
  }, []);

  const place = useCallback(
    (reorder: PendingReorder, childIndex: number, position: number) => {
      const from = reorder.order.indexOf(childIndex);
      if (position === from) return;
      const others = reorder.children.filter((_, index) => index !== childIndex);
      const before = others.map((el) => el.getBoundingClientRect());
      reorder.order = moveItem(reorder.order, from, position);
      if (isIdentity(reorder.order)) {
        restoreOrder(reorder);
        pendingRef.current.delete(reorder.parent);
      } else {
        applyOrder(reorder);
        pendingRef.current.set(reorder.parent, reorder);
      }
      bump();
      const animations = slideFromPreviousSpot(others, before);
      if (animations.length > 0) {
        void Promise.allSettled(animations.map((a) => a.finished)).then(bump);
      }
    },
    [bump]
  );

  const onPointerDown = useCallback(
    (e: PointerEvent) => {
      if (e.button !== 0 || !target?.parentElement) return;
      const reorder = reorderFor(target.parentElement);
      dragRef.current = {
        pointerId: e.pointerId,
        reorder,
        childIndex: reorder.children.indexOf(target),
        slots: reorder.order.map((childIndex) => {
          const rect = reorder.children[childIndex].getBoundingClientRect();
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        }),
      };
      setIsDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
    },
    [target, reorderFor]
  );

  const onPointerMove = useCallback(
    (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      place(drag.reorder, drag.childIndex, nearestSlot({ x: e.clientX, y: e.clientY }, drag.slots));
    },
    [place]
  );

  const onPointerUp = useCallback((e: PointerEvent) => {
    if (dragRef.current?.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setIsDragging(false);
  }, []);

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
      place(reorder, childIndex, position);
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
      for (const reorder of pending.values()) restoreOrder(reorder);
    };
  }, []);

  const pending = Array.from(pendingRef.current.values()).filter((r) => !isStale(r));

  return {
    canReorder: target !== null,
    isDragging,
    layoutVersion,
    pending,
    reset,
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onPointerUp,
      onKeyDown,
    },
  };
}
