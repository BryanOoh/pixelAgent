import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { MoveIcon } from '../ui/icons';
import {
  focusAfterDrag,
  formatFocus,
  hiddenPixels,
  parseFocus,
  readFocusBox,
  readFocusTarget,
  type Focus,
  type Size,
} from './imageFocus';

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

interface ImageFocusHandleProps {
  element: Element;
  values: Record<string, string>;
  onChange: (changes: Record<string, string>) => void;
}

/**
 * A handle in the middle of a cropped picture. Dragging it, or pressing the
 * arrow keys on it, moves the picture inside its frame; the result is one
 * object-position / background-position change.
 */
export function ImageFocusHandle({ element, values, onChange }: ImageFocusHandleProps) {
  const target = useMemo(() => readFocusTarget(element), [element]);
  const [backgroundSize, setBackgroundSize] = useState<Size | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    x: number;
    y: number;
    natural: Size;
    box: Size;
    start: Focus;
    inline: string;
    next: string | null;
  } | null>(null);

  const backgroundUrl = target?.backgroundUrl;
  useEffect(() => {
    setBackgroundSize(null);
    if (!backgroundUrl) return;
    const image = new Image();
    image.onload = () => setBackgroundSize({ width: image.naturalWidth, height: image.naturalHeight });
    image.src = backgroundUrl;
    return () => {
      image.onload = null;
    };
  }, [backgroundUrl]);

  if (!target || !(element instanceof HTMLElement)) return null;
  const { property } = target;

  const measure = (): { natural: Size; box: Size; position: Focus } | null => {
    const natural =
      element instanceof HTMLImageElement
        ? { width: element.naturalWidth, height: element.naturalHeight }
        : element instanceof HTMLVideoElement
          ? { width: element.videoWidth, height: element.videoHeight }
          : backgroundSize;
    if (!natural || !natural.width || !natural.height) return null;
    const current = values[property] ?? getComputedStyle(element).getPropertyValue(property);
    return { natural, box: readFocusBox(element, property), position: parseFocus(current) };
  };

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    const measured = measure();
    if (!measured) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      natural: measured.natural,
      box: measured.box,
      start: measured.position,
      inline: element.style.getPropertyValue(property),
      next: null,
    };
    setDragging(true);
  };

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    drag.next = formatFocus(
      focusAfterDrag(e.clientX - drag.x, e.clientY - drag.y, drag.natural, drag.box, drag.start)
    );
    element.style.setProperty(property, drag.next);
  };

  const end = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setDragging(false);
    if (drag.next === null) return;
    if (drag.inline) element.style.setProperty(property, drag.inline);
    else element.style.removeProperty(property);
    if (drag.next !== formatFocus(drag.start)) onChange({ [property]: drag.next });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const direction = ARROWS[e.key];
    const measured = direction ? measure() : null;
    if (!direction || !measured) return;
    e.preventDefault();
    const percent = e.shiftKey ? 10 : 1;
    const hidden = hiddenPixels(measured.natural, measured.box);
    const next = formatFocus(
      focusAfterDrag(
        (direction[0] * percent * hidden.width) / 100,
        (direction[1] * percent * hidden.height) / 100,
        measured.natural,
        measured.box,
        measured.position
      )
    );
    if (next !== formatFocus(measured.position)) onChange({ [property]: next });
  };

  return (
    <button
      type="button"
      className={`pa-reorder-handle pa-focus-handle ${dragging ? 'pa-reorder-handle--dragging' : ''}`}
      aria-label="Drag to reposition image"
      title="Drag to reposition · arrow keys nudge 1% (Shift 10%)"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
    >
      <MoveIcon />
    </button>
  );
}
