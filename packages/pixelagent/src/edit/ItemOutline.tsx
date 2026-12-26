import type { ReactNode } from 'react';
import { topEdgeAt, type ItemRect } from './reorder';

const STROKE_ROOM = 3;
const LABEL_WIDTH = 140;

/** Top of the handle inside the item, low enough that a slanted edge does not cut it. */
export function handleTop(rect: ItemRect): number {
  const right = rect.left + rect.width;
  return Math.max(topEdgeAt(rect, right - 36), topEdgeAt(rect, right - 8)) - rect.top + 6;
}

/** Top of a label sitting just above the item's left end. */
export function labelTop(rect: ItemRect): number {
  const end = rect.left + Math.min(LABEL_WIDTH, rect.width - 8);
  return Math.min(topEdgeAt(rect, rect.left + 8), topEdgeAt(rect, end)) - 28;
}

interface ItemOutlineProps {
  rect: ItemRect;
  isSelected: boolean;
  /** The item is being carried, so its place is shown as empty. */
  isEmptySlot: boolean;
  children: ReactNode;
}

/** Outlines one self-drawn item, along its real shape when the component reports one. */
export function ItemOutline({ rect, isSelected, isEmptySlot, children }: ItemOutlineProps) {
  const { points, ...box } = rect;
  const shape = points
    ?.map(([x, y]) => `${x - box.left + STROKE_ROOM},${y - box.top + STROKE_ROOM}`)
    .join(' ');
  return (
    <div
      className={[
        'pa-highlight pa-highlight-selected',
        isSelected ? 'pa-highlight-primary' : 'pa-highlight-scope',
        isEmptySlot ? 'pa-reorder-slot' : '',
        shape ? 'pa-highlight-shaped' : '',
      ].join(' ')}
      style={box}
    >
      {shape ? (
        <svg
          aria-hidden="true"
          width={box.width + STROKE_ROOM * 2}
          height={box.height + STROKE_ROOM * 2}
          style={{ left: -STROKE_ROOM, top: -STROKE_ROOM }}
        >
          <polygon className="pa-shape-halo" points={shape} />
          <polygon className="pa-shape-line" points={shape} />
        </svg>
      ) : null}
      {children}
    </div>
  );
}
