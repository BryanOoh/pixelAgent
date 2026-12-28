import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { ApplyPayload } from '@pixelagent/shared';
import {
  objectPayload,
  pickOnPath,
  objectBox,
  pickThreeObject,
  readTransform,
  rememberTransform,
  writeTransform,
  type ObjectTransform,
  type PickedObject,
  type Point,
  type ThreeObject,
  type Triple,
} from './threeObject';
import type { VersionCompanion } from './useEditPreview';

interface ObjectEdit {
  picked: PickedObject;
  /** What the source says, as read when the first change was made. */
  base: ObjectTransform;
  current: ObjectTransform;
  restore: () => void;
}

export interface PendingObject {
  label: string;
  tag: string;
  payload: ApplyPayload;
}

const DRAG_THRESHOLD = 4;
const DEGREES_PER_PIXEL = 0.5;
const SNAP_DEGREES = 15;
const GESTURE_GAP_MS = 500;
const PLACES: Record<keyof ObjectTransform, number> = { position: 3, rotation: 1, scale: 3 };

const sameBox = (a: Point[] | null, b: Point[] | null) =>
  a === b ||
  (!!a && !!b && a.every((p, i) => Math.abs(p.x - b[i].x) < 0.5 && Math.abs(p.y - b[i].y) < 0.5));

const stashedOr = (stashed: unknown, live: Map<ThreeObject, ObjectEdit>) =>
  (stashed as Map<ThreeObject, ObjectEdit> | undefined) ?? live;

const pendingOf = (edits: Map<ThreeObject, ObjectEdit>): PendingObject[] =>
  [...edits.values()]
    .map((edit) => ({
      label: edit.picked.label,
      tag: edit.picked.tagName,
      payload: objectPayload(edit.picked, edit.base, edit.current),
    }))
    .filter(({ payload }) => payload.changes.length > 0);

const changesIn = (pending: PendingObject[]) =>
  pending.reduce((sum, { payload }) => sum + payload.changes.length, 0);

export const snapAngle = (degrees: number, on: boolean) =>
  on ? Math.round(degrees / SNAP_DEGREES) * SNAP_DEGREES : degrees;

/**
 * Picking and editing react-three-fiber objects inside a canvas, as part of
 * Edit mode: an outline follows the pointer, a click takes the object, a drag
 * on it turns it and its corners scale it. Changes show on the object at once
 * and stay pending, like style changes, until they are applied or reset.
 *
 * `pushUndo` is the Edit panel's: each gesture adds one step to its history.
 */
export function useThreeObject(
  selectedElement: Element | null,
  disabled: boolean,
  pushUndo: (revert?: () => void) => void
) {
  const [pickedAny, setPicked] = useState<PickedObject | null>(null);
  const [hover, setHover] = useState<{ box: Point[]; picked: PickedObject } | null>(null);
  const [depth, setDepth] = useState(0);
  const depthRef = useRef(depth);
  depthRef.current = depth;
  const [activeAxis, setActiveAxis] = useState<number | null>(null);
  const [box, setBox] = useState<Point[] | null>(null);
  const [edits, setEdits] = useState<Map<ThreeObject, ObjectEdit>>(new Map());
  const [linked, setLinked] = useState(true);
  const editsRef = useRef(edits);
  editsRef.current = edits;
  const lastChange = useRef(0);

  const picked = pickedAny && pickedAny.canvas === selectedElement ? pickedAny : null;
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  const current = picked
    ? (edits.get(picked.object)?.current ?? readTransform(picked.object))
    : null;

  /** Steps to another object on the picked one's path: out to a parent, or back in. */
  const select = useCallback((object: ThreeObject) => {
    const from = pickedRef.current;
    const next = from && pickOnPath(from, object);
    if (!next) return;
    setPicked(next);
    setDepth(next.path.indexOf(object));
  }, []);

  const currentOf = (target: PickedObject) =>
    editsRef.current.get(target.object)?.current ?? readTransform(target.object);

  const show = useCallback((target: PickedObject, next: ObjectTransform) => {
    const known = editsRef.current.get(target.object);
    const edit: ObjectEdit = known
      ? { ...known, current: next }
      : {
          picked: target,
          base: readTransform(target.object),
          current: next,
          restore: rememberTransform(target),
        };
    const map = new Map(editsRef.current).set(target.object, edit);
    editsRef.current = map;
    setEdits(map);
    writeTransform(target, next);
  }, []);

  const checkpoint = useCallback(
    (target: PickedObject) => {
      const before = currentOf(target);
      pushUndo(() => show(target, before));
    },
    [pushUndo, show]
  );

  /** A field edit; edits closer together than a pause are one step of history. */
  const setAxis = (key: keyof ObjectTransform, axis: number, value: number) => {
    if (!picked || !current) return;
    const now = performance.now();
    if (now - lastChange.current > GESTURE_GAP_MS) checkpoint(picked);
    lastChange.current = now;
    const before = current[key];
    const ratio = before[axis] === 0 ? null : value / before[axis];
    const triple = before.map((v, i) => {
      if (i === axis) return value;
      if (key !== 'scale' || !linked) return v;
      return ratio === null ? value : v * ratio;
    });
    show(picked, {
      ...current,
      [key]: triple.map((v) => Number(v.toFixed(PLACES[key]))) as Triple,
    });
  };

  useEffect(() => {
    if (disabled) {
      setHover(null);
      return;
    }
    let pressedAt = { x: 0, y: 0 };
    const onPress = (e: PointerEvent) => {
      pressedAt = { x: e.clientX, y: e.clientY };
    };
    const take = (next: PickedObject | null) => {
      setPicked(next);
      setHover(null);
      if (!next) return;
      const { scale } = readTransform(next.object);
      setLinked(scale.every((v) => v === scale[0]));
    };
    const onClick = (e: MouseEvent) => {
      const canvas = e.target;
      if (!(canvas instanceof HTMLCanvasElement)) return;
      if (Math.hypot(e.clientX - pressedAt.x, e.clientY - pressedAt.y) >= DRAG_THRESHOLD) return;
      const next = pickThreeObject(canvas, e.clientX, e.clientY, depthRef.current);
      if (!next) setDepth(0);
      take(next);
    };
    const onDoubleClick = (e: MouseEvent) => {
      const canvas = e.target;
      const from = pickedRef.current;
      if (!(canvas instanceof HTMLCanvasElement) || from?.canvas !== canvas) return;
      const inside = from.path.indexOf(from.object) + 1;
      const next = pickThreeObject(canvas, e.clientX, e.clientY, inside);
      if (!next || next.object === from.object) return;
      e.preventDefault();
      e.stopPropagation();
      setDepth(inside);
      take(next);
    };
    const onKey = (e: KeyboardEvent) => {
      const from = pickedRef.current;
      const at = from ? from.path.indexOf(from.object) : 0;
      const typing = e.target instanceof HTMLElement && e.target.matches('input, textarea, select');
      if (e.key !== 'Escape' || !from || at === 0 || typing) return;
      e.preventDefault();
      e.stopPropagation();
      select(from.path[at - 1]);
    };

    let frame = 0;
    const onMove = (e: MouseEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const canvas = e.target;
        const under =
          canvas instanceof HTMLCanvasElement && e.buttons === 0
            ? pickThreeObject(canvas, e.clientX, e.clientY, depthRef.current)
            : null;
        const box = under && under.object !== pickedRef.current?.object ? objectBox(under) : null;
        setHover((prev) =>
          sameBox(prev?.box ?? null, box) ? prev : box && under ? { box, picked: under } : null
        );
      });
    };

    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('dblclick', onDoubleClick, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousemove', onMove, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('dblclick', onDoubleClick, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousemove', onMove, true);
    };
  }, [disabled, select]);

  useEffect(() => {
    if (!picked) {
      setBox(null);
      return;
    }
    let frame = requestAnimationFrame(function track() {
      const next = objectBox(picked);
      setBox((prev) => (sameBox(prev, next) ? prev : next));
      frame = requestAnimationFrame(track);
    });
    return () => cancelAnimationFrame(frame);
  }, [picked]);

  useEffect(() => {
    if (disabled || !picked) return;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || e.target !== picked.canvas) return;
      const under = pickThreeObject(picked.canvas, e.clientX, e.clientY);
      if (!under?.path.includes(picked.object)) return;
      e.preventDefault();
      e.stopPropagation();
      const start = { x: e.clientX, y: e.clientY, rotation: currentOf(picked).rotation };
      let moved = false;
      const onMove = (m: PointerEvent) => {
        const dx = m.clientX - start.x;
        const dy = m.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        if (!moved) {
          checkpoint(picked);
          document.documentElement.style.cursor = 'grabbing';
        }
        moved = true;
        show(picked, {
          ...currentOf(picked),
          rotation: [
            snapAngle(Math.round(start.rotation[0] + dy * DEGREES_PER_PIXEL), m.shiftKey),
            snapAngle(Math.round(start.rotation[1] + dx * DEGREES_PER_PIXEL), m.shiftKey),
            start.rotation[2],
          ],
        });
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onUp, true);
        document.documentElement.style.cursor = '';
      };
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [disabled, picked, show, checkpoint]);

  const resize = useRef<{ cx: number; cy: number; reach: number; scale: Triple } | null>(null);
  const resizeHandleProps = {
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (!box || !picked) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const cx = box.reduce((sum, p) => sum + p.x, 0) / box.length;
      const cy = box.reduce((sum, p) => sum + p.y, 0) / box.length;
      resize.current = {
        cx,
        cy,
        reach: Math.max(8, Math.hypot(e.clientX - cx, e.clientY - cy)),
        scale: currentOf(picked).scale,
      };
      checkpoint(picked);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = resize.current;
      if (!drag || !picked) return;
      const factor = Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) / drag.reach;
      show(picked, {
        ...currentOf(picked),
        scale: drag.scale.map((v) => Number((v * factor).toFixed(PLACES.scale))) as Triple,
      });
    },
    onPointerUp: () => {
      resize.current = null;
    },
    onPointerCancel: () => {
      resize.current = null;
    },
  };

  const pending = pendingOf(edits);

  /** Puts every object back as the source has it and forgets the changes. */
  const reset = useCallback(() => {
    for (const edit of editsRef.current.values()) edit.restore();
    editsRef.current = new Map();
    setEdits(editsRef.current);
  }, []);

  /**
   * Forgets the changes that were written, without touching the objects: the
   * source now says the same. A prop the patcher left out stays pending.
   */
  const applied = useCallback((unwritten: ApplyPayload[] = []) => {
    const kept = new Map<ThreeObject, ObjectEdit>();
    for (const [object, edit] of editsRef.current) {
      const left = unwritten.find(
        (u) => u.sourceFile === edit.picked.sourceFile && u.lineNumber === edit.picked.lineNumber
      );
      if (!left) continue;
      const base = { ...edit.current };
      for (const { property } of left.changes) {
        const key = property as keyof ObjectTransform;
        if (key in base) base[key] = edit.base[key];
      }
      kept.set(object, { ...edit, base });
    }
    editsRef.current = kept;
    setEdits(kept);
  }, []);

  /**
   * The same changes as the Edit panel's versions keep them: taken off the
   * objects for a version that is put away, and put back for the one shown.
   */
  const versions = useRef<VersionCompanion>({
    stash: () => {
      const taken = editsRef.current;
      for (const edit of taken.values()) edit.restore();
      editsRef.current = new Map();
      setEdits(editsRef.current);
      return taken;
    },
    show: (stashed) => {
      const shown = (stashed as Map<ThreeObject, ObjectEdit> | undefined) ?? new Map();
      for (const edit of shown.values()) writeTransform(edit.picked, edit.current);
      editsRef.current = shown;
      setEdits(shown);
    },
    count: (stashed) => changesIn(pendingOf(stashedOr(stashed, editsRef.current))),
    summary: (stashed) =>
      pendingOf(stashedOr(stashed, editsRef.current)).flatMap(({ payload }) =>
        payload.changes.map((change) => `${change.property} ${change.newValue}`)
      ),
  }).current;

  /** Shows the objects without their changes; the returned function puts the changes back. */
  const peekOriginal = useCallback((): (() => void) => {
    const shown = [...editsRef.current.values()];
    for (const edit of shown) edit.restore();
    return () => {
      for (const edit of shown) writeTransform(edit.picked, edit.current);
    };
  }, []);

  useEffect(
    () => () => {
      for (const edit of editsRef.current.values()) edit.restore();
    },
    []
  );

  return {
    picked,
    hover,
    box,
    current,
    select,
    activeAxis,
    setActiveAxis,
    linked,
    setLinked,
    setAxis,
    resizeHandleProps,
    pending,
    pendingCount: changesIn(pending),
    versions,
    reset,
    applied,
    peekOriginal,
  };
}

export type ThreeObjectApi = ReturnType<typeof useThreeObject>;
