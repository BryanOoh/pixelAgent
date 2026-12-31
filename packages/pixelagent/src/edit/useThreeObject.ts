import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { ApplyPayload } from '@pixelagent/shared';
import { isPixelAgentElement, pickObjectAt } from '../annotate/pickElement';
import {
  alongAxis,
  dragPath,
  lookPayload,
  lookTargets,
  objectPayload,
  pickOnPath,
  objectBox,
  pagePlacedCount,
  pickedFromHit,
  pickThreeObject,
  readLook,
  readTransform,
  rememberLook,
  previewLook,
  releaseLook,
  releaseTransform,
  rememberTransform,
  sameTransform,
  sceneObjectsAt,
  writeTransform,
  type Look,
  type LookTarget,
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

/** The part of a picked object the panel shows, one at a time. */
export type ThreeView = 'object' | 'material' | 'lights';

/** The same for a material's or a light's colour and numbers. */
interface LookEdit {
  picked: PickedObject;
  target: LookTarget;
  base: Look;
  current: Look;
  restore: () => void;
}

type AnyEdit = ObjectEdit | LookEdit;
/** A transform is kept under its object, a look under `lookKey`: a light can have both. */
type Edits = Map<ThreeObject | string, AnyEdit>;

const lookKey = (target: LookTarget) => `look:${target.object.uuid}`;
const transformIn = (edits: Edits, object: ThreeObject) =>
  edits.get(object) as ObjectEdit | undefined;
const lookIn = (edits: Edits, target: LookTarget) =>
  edits.get(lookKey(target)) as LookEdit | undefined;

const write = (edit: AnyEdit) => {
  if (!('target' in edit)) return writeTransform(edit.picked, edit.current);
  previewLook(edit.target.object, edit.base, edit.current);
  edit.picked.redraw();
};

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

const stashedOr = (stashed: unknown, live: Edits) => (stashed as Edits | undefined) ?? live;

const pendingOf = (edits: Edits): PendingObject[] =>
  [...edits.values()]
    .map((edit) =>
      'target' in edit
        ? {
            label: edit.target.label,
            tag: edit.target.tagName,
            payload: lookPayload(edit.picked, edit.target, edit.base, edit.current),
          }
        : {
            label: edit.picked.label,
            tag: edit.picked.tagName,
            payload: objectPayload(edit.picked, edit.base, edit.current),
          }
    )
    .filter(({ payload }) => payload.changes.length > 0);

const changesIn = (pending: PendingObject[]) =>
  pending.reduce((sum, { payload }) => sum + payload.changes.length, 0);

export const snapAngle = (degrees: number, on: boolean) =>
  on ? Math.round(degrees / SNAP_DEGREES) * SNAP_DEGREES : degrees;

/**
 * The object to take at a viewport point: by ray where the scene is written in
 * JSX, otherwise by box, which also reaches a canvas that takes no pointer
 * events. `step` walks from the object in front to the ones behind it.
 */
function pickAt(target: EventTarget | null, x: number, y: number, depth: number, step = 0) {
  const byRay = target instanceof HTMLCanvasElement ? pickThreeObject(target, x, y, depth) : null;
  if (byRay || isPixelAgentElement(target)) return byRay;
  const hit = pickObjectAt(x, y, step);
  return hit && pickedFromHit(hit);
}

/**
 * Picking and editing three.js objects inside a canvas, as part of Edit mode:
 * an outline follows the pointer, a click takes the object, a drag on it turns
 * it, with Cmd or Ctrl moves it freely, its axis arrows move it along one axis
 * and its corners scale it. Its materials and the lights of its scene are
 * edited from the panel. Changes show at once and stay pending, like
 * style changes, until they are applied or reset.
 *
 * `pushUndo` is the Edit panel's: each gesture adds one step to its history.
 */
export function useThreeObject(
  selectedElement: Element | null,
  disabled: boolean,
  pushUndo: (revert?: () => void) => void,
  onSelectElement: (element: Element | null) => void
) {
  const [pickedAny, setPicked] = useState<PickedObject | null>(null);
  const [hover, setHover] = useState<{ box: Point[]; picked: PickedObject } | null>(null);
  const [depth, setDepth] = useState(0);
  const depthRef = useRef(depth);
  depthRef.current = depth;
  const [activeAxis, setActiveAxis] = useState<number | null>(null);
  const [box, setBox] = useState<Point[] | null>(null);
  /** Whether the pointer is on an object taken by box, where the element above the canvas is not what is pointed at. */
  const [overUnwritten, setOverUnwritten] = useState(false);
  const [edits, setEdits] = useState<Edits>(new Map());
  const [linked, setLinked] = useState(true);
  const editsRef = useRef(edits);
  editsRef.current = edits;
  /** Counts the objects the page was seen to place in code, so their payloads are built again. */
  const [, setPlacedSeen] = useState(0);
  const lastChange = useRef(0);
  const lastLook = useRef({ at: 0, field: '' });

  const picked = pickedAny && pickedAny.canvas === selectedElement ? pickedAny : null;
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  const current = picked
    ? (transformIn(edits, picked.object)?.current ?? readTransform(picked.object))
    : null;
  const targets = useMemo(() => (picked ? lookTargets(picked.object, picked.mesh) : null), [picked]);
  const [lightId, setLightId] = useState('');
  const [isolated, setIsolated] = useState(false);
  const [view, setView] = useState<ThreeView>('object');
  const lights = targets?.lights ?? [];
  const light =
    lights.find((t) => t.object.uuid === lightId) ??
    lights.find((t) => !t.object.isAmbientLight && t.object.type !== 'HemisphereLight') ??
    lights.find((t) => !t.object.isAmbientLight) ??
    lights[0] ??
    null;

  useEffect(() => {
    if (!picked) setIsolated(false);
  }, [picked]);

  useEffect(() => {
    if (!isolated || !light || !picked) return;
    const others = lights.filter((t) => t !== light && lookOf(t).visible !== false);
    for (const { object } of others) object.visible = false;
    picked.redraw();
    return () => {
      for (const { object } of others) object.visible = true;
      picked.redraw();
    };
  }, [isolated, light, picked]);

  /** Steps to another object on the picked one's path: out to a parent, or back in. */
  const select = useCallback((object: ThreeObject) => {
    const from = pickedRef.current;
    const next = from && pickOnPath(from, object);
    if (!next) return;
    setPicked(next);
    setDepth(next.path.indexOf(object));
  }, []);

  const currentOf = (target: PickedObject) =>
    transformIn(editsRef.current, target.object)?.current ?? readTransform(target.object);

  const show = useCallback((target: PickedObject, next: ObjectTransform) => {
    const known = transformIn(editsRef.current, target.object);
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
    if (sameTransform(edit.base, next)) edit.restore();
    else writeTransform(target, next);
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

  /** `edits` is read so a change, an undo or a reset draws the fields again. */
  const lookOf = (target: LookTarget): Look =>
    lookIn(edits, target)?.current ?? readLook(target.object);

  const showLook = useCallback((on: PickedObject, target: LookTarget, next: Look) => {
    const known = lookIn(editsRef.current, target);
    const edit: LookEdit = known
      ? { ...known, current: next }
      : {
          picked: on,
          target,
          base: readLook(target.object),
          current: next,
          restore: rememberLook(target.object, on.redraw),
        };
    const map = new Map(editsRef.current).set(lookKey(target), edit);
    editsRef.current = map;
    setEdits(map);
    write(edit);
  }, []);

  /**
   * A material or light edit of one or more values. Edits of the same values
   * closer together than a pause are one step of history; a drag says where
   * its own step starts and goes on.
   */
  const setLook = (
    target: LookTarget,
    patch: Omit<Look, 'transparent'>,
    drag?: 'start' | 'move'
  ) => {
    const before = lookIn(editsRef.current, target)?.current ?? readLook(target.object);
    const keys = Object.keys(patch) as Array<keyof typeof patch>;
    if (!picked || keys.every((key) => String(before[key]) === String(patch[key]))) return;
    const now = performance.now();
    const field = `${lookKey(target)}.${keys.join()}`;
    const paused = now - lastLook.current.at > GESTURE_GAP_MS || lastLook.current.field !== field;
    if (drag ? drag === 'start' : paused) pushUndo(() => showLook(picked, target, before));
    lastLook.current = { at: now, field };
    const next: Look = { ...before, ...patch };
    if (patch.opacity !== undefined) {
      const base = lookIn(editsRef.current, target)?.base ?? before;
      next.transparent = base.transparent || patch.opacity < 1;
    }
    showLook(picked, target, next);
  };

  /** What the source says a material or light is, whatever has been changed since. */
  const baseLookOf = (target: LookTarget): Look =>
    lookIn(edits, target)?.base ?? readLook(target.object);

  /** Several materials or lights changed together, as one step of history. */
  const setLooks = (changes: Array<[LookTarget, Omit<Look, 'transparent'>]>) => {
    if (!picked) return;
    const before = changes.map(
      ([target]) => lookIn(editsRef.current, target)?.current ?? readLook(target.object)
    );
    pushUndo(() => changes.forEach(([target], i) => showLook(picked, target, before[i])));
    lastLook.current = { at: 0, field: '' };
    changes.forEach(([target, patch], i) => showLook(picked, target, { ...before[i], ...patch }));
  };

  useEffect(() => {
    if (disabled) {
      setHover(null);
      setOverUnwritten(false);
      return;
    }
    let pressedAt = { x: 0, y: 0 };
    const onPress = (e: PointerEvent) => {
      pressedAt = { x: e.clientX, y: e.clientY };
    };
    const take = (next: PickedObject | null) => {
      setPicked(next);
      setHover(null);
      setView('object');
      if (!next) return;
      const { scale } = readTransform(next.object);
      setLinked(scale.every((v) => v === scale[0]));
    };
    let last = { x: NaN, y: NaN, step: 0 };
    const onClick = (e: MouseEvent) => {
      if (Math.hypot(e.clientX - pressedAt.x, e.clientY - pressedAt.y) >= DRAG_THRESHOLD) return;
      const again = Math.hypot(e.clientX - last.x, e.clientY - last.y) < DRAG_THRESHOLD;
      last = { x: e.clientX, y: e.clientY, step: again ? last.step + 1 : 0 };
      const next = pickAt(e.target, e.clientX, e.clientY, depthRef.current, last.step);
      if (!next && !(e.target instanceof HTMLCanvasElement)) return;
      if (!next) setDepth(0);
      take(next);
      if (next && e.target !== next.canvas) {
        e.preventDefault();
        e.stopPropagation();
        onSelectElement(next.canvas);
      }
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
        const under =
          e.buttons === 0 ? pickAt(e.target, e.clientX, e.clientY, depthRef.current) : null;
        setOverUnwritten(!!under && !under.sourceFile);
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
  }, [disabled, select, onSelectElement]);

  useEffect(() => {
    if (!picked) {
      setBox(null);
      return;
    }
    let frame = requestAnimationFrame(function track() {
      const next = objectBox(picked);
      setBox((prev) => (sameBox(prev, next) ? prev : next));
      setPlacedSeen(pagePlacedCount());
      frame = requestAnimationFrame(track);
    });
    return () => cancelAnimationFrame(frame);
  }, [picked]);

  useEffect(() => {
    if (disabled || !picked) return;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const onPicked = picked.sourceFile
        ? e.target === picked.canvas &&
          pickThreeObject(picked.canvas, e.clientX, e.clientY)?.path.includes(picked.object)
        : !isPixelAgentElement(e.target) &&
          pickObjectAt(e.clientX, e.clientY)?.canvas === picked.canvas &&
          sceneObjectsAt(picked.canvas, e.clientX, e.clientY).some((hit) => hit.object === picked.object);
      if (!onPicked) return;
      e.preventDefault();
      e.stopPropagation();
      const start = { x: e.clientX, y: e.clientY, ...currentOf(picked) };
      const path = dragPath(picked);
      const turning = !(e.metaKey || e.ctrlKey);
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
        if (turning || !path) {
          show(picked, {
            ...currentOf(picked),
            rotation: [
              snapAngle(Math.round(start.rotation[0] + dy * DEGREES_PER_PIXEL), m.shiftKey),
              snapAngle(Math.round(start.rotation[1] + dx * DEGREES_PER_PIXEL), m.shiftKey),
              start.rotation[2],
            ],
          });
          return;
        }
        const across = m.shiftKey && Math.abs(dx) < Math.abs(dy) ? 0 : dx;
        const down = m.shiftKey && across !== 0 ? 0 : dy;
        const way = path(across, down);
        show(picked, {
          ...currentOf(picked),
          position: start.position.map((v, i) =>
            Number((v + way[i]).toFixed(PLACES.position))
          ) as Triple,
        });
      };
      const swallow = (click: MouseEvent) => {
        click.preventDefault();
        click.stopPropagation();
      };
      const onUp = () => {
        if (moved) {
          window.addEventListener('click', swallow, { capture: true, once: true });
          setTimeout(() => window.removeEventListener('click', swallow, true));
        }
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

  const slide = useRef<{ x: number; y: number; position: Triple; along: (dx: number, dy: number) => Triple } | null>(
    null
  );
  /** An arrow at the end of one of the object's axes: a drag on it moves the object along that axis only. */
  const moveHandleProps = (axis: number) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      const along = picked && alongAxis(picked, axis);
      if (!picked || !along) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      slide.current = { x: e.clientX, y: e.clientY, position: currentOf(picked).position, along };
      checkpoint(picked);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = slide.current;
      if (!drag || !picked) return;
      const by = drag.along(e.clientX - drag.x, e.clientY - drag.y);
      show(picked, {
        ...currentOf(picked),
        position: drag.position.map((v, i) => Number((v + by[i]).toFixed(PLACES.position))) as Triple,
      });
    },
    onPointerUp: () => {
      slide.current = null;
    },
    onPointerCancel: () => {
      slide.current = null;
    },
  });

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
    const kept: Edits = new Map();
    for (const [key, edit] of editsRef.current) {
      const { sourceFile, lineNumber } = 'target' in edit ? edit.target : edit.picked;
      const source: Record<string, unknown> = { ...edit.base };
      const base: Record<string, unknown> = { ...edit.current };
      let left = false;
      for (const u of unwritten) {
        if (u.sourceFile !== sourceFile || u.lineNumber !== lineNumber) continue;
        for (const { property } of u.changes) {
          if (!(property in source)) continue;
          base[property] = source[property];
          left = true;
        }
      }
      if (left) kept.set(key, { ...edit, base } as AnyEdit);
      else if ('target' in edit) releaseLook(edit.target.object);
      else releaseTransform(edit.picked.object);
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
      const shown: Edits = (stashed as Edits | undefined) ?? new Map();
      for (const edit of shown.values()) write(edit);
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
      shown.forEach(write);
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
    overUnwritten,
    box,
    current,
    select,
    activeAxis,
    setActiveAxis,
    linked,
    setLinked,
    setAxis,
    targets,
    light,
    setLightId: (id: string) => {
      setLightId(id);
      setView('lights');
    },
    isolated,
    setIsolated,
    view,
    setView,
    lookOf,
    baseLookOf,
    setLook,
    setLooks,
    resizeHandleProps,
    moveHandleProps,
    pending,
    pendingCount: changesIn(pending),
    versions,
    reset,
    applied,
    peekOriginal,
  };
}

export type ThreeObjectApi = ReturnType<typeof useThreeObject>;
