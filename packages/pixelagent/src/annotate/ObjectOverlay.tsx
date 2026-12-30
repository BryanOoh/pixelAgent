import { useEffect, useState } from 'react';
import { ElementLabel } from '../ui/ElementLabel';
import { boxOutline, objectBox, type Point, type SceneObject } from '../edit/threeObject';

interface ObjectOverlayProps {
  hovered: SceneObject | null;
  selected: SceneObject | null;
}

const edges = (lines: Array<[Point, Point]>) =>
  lines.map(([a, b]) => `M${a.x} ${a.y}L${b.x} ${b.y}`).join('');

/**
 * The box of the three.js object under the pointer and of the one a note is
 * being written for, drawn as Edit mode draws a picked object, without its
 * axes and handles. The boxes are read each frame, so they follow a model that moves.
 */
export function ObjectOverlay({ hovered, selected }: ObjectOverlayProps) {
  const [boxes, setBoxes] = useState<Array<Point[] | null>>([null, null]);

  useEffect(() => {
    if (!hovered && !selected) {
      setBoxes([null, null]);
      return;
    }
    let last = '';
    let frame = requestAnimationFrame(function track() {
      const next = [hovered?.object === selected?.object ? null : hovered, selected].map(
        (target) => target && objectBox(target)
      );
      const key = next
        .map((box) => box?.map((p) => `${Math.round(p.x * 2)},${Math.round(p.y * 2)}`).join(' '))
        .join('|');
      if (key !== last) {
        last = key;
        setBoxes(next);
      }
      frame = requestAnimationFrame(track);
    });
    return () => cancelAnimationFrame(frame);
  }, [hovered, selected]);

  return (
    <>
      {[hovered, selected].map((target, i) => {
        const box = boxes[i];
        if (!target || !box) return null;
        const { front, back } = boxOutline(box);
        return (
          <div key={i}>
            <svg
              className={`pa-three-outline${i === 0 ? ' pa-three-outline--hover' : ''}`}
              aria-hidden="true"
            >
              <path className="pa-three-edge--back" d={edges(back)} />
              <path d={edges(front)} />
            </svg>
            <div
              className="pa-tooltip"
              style={{
                left: Math.max(4, Math.min(...box.map((p) => p.x))),
                top: Math.max(4, Math.min(...box.map((p) => p.y)) - 30),
              }}
            >
              <ElementLabel tag={target.object.type} label={target.object.name || target.object.type} />
            </div>
          </div>
        );
      })}
    </>
  );
}
