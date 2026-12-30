import type { ApplyPayload, StyleChange } from '@pixelagent/shared';
import { getCssSelector } from '@pixelagent/shared';

interface Vec3 {
  x: number;
  y: number;
  z: number;
  set(x: number, y: number, z: number): unknown;
}

interface Matrix {
  elements: ArrayLike<number>;
}

/** The parts of a three.js Object3D this file reads; three.js is not a dependency. */
export interface ThreeObject {
  uuid: string;
  name: string;
  type: string;
  parent: ThreeObject | null;
  children: ThreeObject[];
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  matrix: Matrix;
  matrixWorld: Matrix;
  geometry?: {
    boundingBox: { min: Vec3; max: Vec3 } | null;
    computeBoundingBox(): void;
  };
  updateWorldMatrix?(parents: boolean, children: boolean): void;
  visible?: boolean;
  /** False when the page writes `matrix` itself; position, rotation and scale are then not what is drawn. */
  matrixAutoUpdate?: boolean;
  material?: ThreeMaterial | ThreeMaterial[];
  /** `tag@file:line` of the JSX tag, stamped by the source plugin. */
  paSrc?: string;
}

interface ThreeMaterial {
  visible?: boolean;
  colorWrite?: boolean;
  depthWrite?: boolean;
}

interface ThreeCamera {
  matrixWorldInverse?: Matrix;
  projectionMatrix?: Matrix;
}

interface Raycaster {
  setFromCamera(point: { x: number; y: number }, camera: ThreeCamera): void;
  intersectObjects(objects: ThreeObject[], recursive: boolean): Array<{ object: ThreeObject }>;
}

interface ThreeScene extends ThreeObject {
  isScene?: boolean;
  __r3f?: { root?: { getState(): { raycaster?: Raycaster; invalidate?(): void } } };
}

interface ThreeRenderer {
  isWebGLRenderer?: boolean;
  domElement: HTMLCanvasElement;
  render(scene: ThreeScene, camera: ThreeCamera): unknown;
}

export type Triple = [number, number, number];

export interface ObjectTransform {
  position: Triple;
  /** Degrees around x, y, z. */
  rotation: Triple;
  scale: Triple;
}

/** An object as one pass draws it: the canvas it is on and the camera of that pass. */
export interface SceneObject {
  canvas: HTMLCanvasElement;
  object: ThreeObject;
  camera: ThreeCamera;
}

/** A pick by box: the object taken, the mesh of it that was under the point, and the point inside the canvas. */
export interface ObjectHit extends SceneObject {
  mesh: ThreeObject;
  at: Point;
}

export interface PickedObject extends SceneObject {
  /** Every object around the hit that has a JSX line, outermost first. */
  path: ThreeObject[];
  label: string;
  /** The JSX tag the object was written as: `group`, `mesh`, `primitive`. */
  tagName: string;
  sourceFile: string;
  lineNumber: number;
  /** Asks a scene that only draws on demand to draw again. */
  redraw: () => void;
}

const views = new WeakMap<HTMLCanvasElement, Map<ThreeScene, ThreeCamera>>();

/**
 * Remembers every scene and camera a canvas was drawn with in its latest
 * frame, in drawing order. three.js announces every renderer it constructs on
 * `__THREE_DEVTOOLS__`, so this has to run before the app creates its renderer
 * and needs nothing declared in the app. A frame is the passes drawn before
 * the running task ends; a scene drawn twice in it keeps its last camera.
 * Note: a pass drawn into a render target counts like one drawn to the
 * canvas; skip those by `renderer.getRenderTarget()` if a mirror or portal
 * scene ever gets picked.
 */
export function watchThreeScenes(host: { __THREE_DEVTOOLS__?: EventTarget }): void {
  const hook = (host.__THREE_DEVTOOLS__ ??= new EventTarget());
  hook.addEventListener('observe', (event) => {
    const renderer = (event as CustomEvent<ThreeRenderer | undefined>).detail;
    if (!renderer?.isWebGLRenderer) return;
    const render = renderer.render;
    let drawing = false;
    renderer.render = function (scene, camera) {
      if (scene?.isScene && scene.children.length > 0) {
        if (!drawing) {
          drawing = true;
          views.set(renderer.domElement, new Map());
          queueMicrotask(() => {
            drawing = false;
          });
        }
        views.get(renderer.domElement)!.set(scene, camera);
      }
      return render.call(this, scene, camera);
    };
  });
}

/**
 * The object drawn under a viewport point. The objects around the hit that
 * have a JSX line of their own form a path, outermost first; `depth` says how
 * far in the pick goes, so 0 takes the whole model and a deeper pick falls
 * back to the innermost object there is.
 * Note: react-three-fiber only, because the raycaster comes from its
 * store; `sceneObjectsAt` picks in any scene, by box.
 */
export function pickThreeObject(
  canvas: HTMLCanvasElement,
  x: number,
  y: number,
  depth = 0
): PickedObject | null {
  const view = [...(views.get(canvas) ?? [])].find(([scene]) => scene.__r3f);
  const state = view?.[0].__r3f?.root?.getState();
  if (!view || !state?.raycaster) return null;
  const [scene, camera] = view;

  const box = canvas.getBoundingClientRect();
  state.raycaster.setFromCamera(
    { x: ((x - box.left) / box.width) * 2 - 1, y: -((y - box.top) / box.height) * 2 + 1 },
    camera
  );
  const hit = state.raycaster.intersectObjects(scene.children, true)[0]?.object;
  const owners: ThreeObject[] = [];
  for (let node: ThreeObject | null = hit ?? null; node; node = node.parent) {
    if (node.paSrc) owners.unshift(node);
  }
  const owner = owners[Math.min(depth, owners.length - 1)];
  const source = owner && readSource(owner);
  if (!source) return null;

  return {
    canvas,
    object: owner,
    path: owners,
    camera,
    ...source,
    redraw: () => state.invalidate?.(),
  };
}

export function readSource(
  object: ThreeObject
): Pick<PickedObject, 'label' | 'tagName' | 'sourceFile' | 'lineNumber'> | null {
  const source = object.paSrc?.match(/^(\w+)@(.*):(\d+)$/);
  return source
    ? {
        label: object.name || object.type,
        tagName: source[1],
        sourceFile: source[2],
        lineNumber: Number(source[3]),
      }
    : null;
}

/** The same pick moved to another object on its path: a step out to a parent or back in. */
export function pickOnPath(picked: PickedObject, object: ThreeObject): PickedObject | null {
  const source = picked.path.includes(object) ? readSource(object) : null;
  return source ? { ...picked, object, ...source } : null;
}

function transformPoint(m: ArrayLike<number>, [x, y, z]: number[]): number[] {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
  return [
    (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
    (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
    (m[2] * x + m[6] * y + m[10] * z + m[14]) / w,
  ];
}

export interface Point {
  x: number;
  y: number;
}

/**
 * The box around everything the object draws, in the object's own axes, as its
 * eight corners in viewport pixels. Corner `i` is at the max of x, y, z where
 * bit 0, 1, 2 of `i` is set. Null when the object draws nothing or reaches
 * behind the camera, where a corner has no place on screen.
 */
export function objectBox(target: SceneObject): Point[] | null {
  return projectBox(target)?.corners ?? null;
}

/** The corners of `objectBox`, and how far in front of the camera each one is. */
function projectBox({ canvas, camera, object }: SceneObject): { corners: Point[]; depths: number[] } | null {
  const { matrixWorldInverse, projectionMatrix } = camera;
  if (!matrixWorldInverse || !projectionMatrix) return null;
  object.updateWorldMatrix?.(true, true);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];

  const visit = (node: ThreeObject) => {
    const geometry = node.geometry;
    if (geometry) {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox!;
      for (let i = 0; i < 8; i++) {
        let point = [i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z];
        for (let n = node; n !== object; n = n.parent!) point = transformPoint(n.matrix.elements, point);
        point.forEach((v, axis) => {
          low[axis] = Math.min(low[axis], v);
          high[axis] = Math.max(high[axis], v);
        });
      }
    }
    node.children.forEach(visit);
  };
  visit(object);
  if (!Number.isFinite(low[0])) return null;

  const box = canvas.getBoundingClientRect();
  const corners: Point[] = [];
  const depths: number[] = [];
  for (let i = 0; i < 8; i++) {
    const local = [0, 1, 2].map((axis) => (i & (1 << axis) ? high : low)[axis]);
    const world = transformPoint(object.matrixWorld.elements, local);
    const view = transformPoint(matrixWorldInverse.elements, world);
    if (view[2] >= 0) return null;
    depths.push(-view[2]);
    const [x, y] = transformPoint(projectionMatrix.elements, view);
    corners.push({
      x: box.left + ((x + 1) / 2) * box.width,
      y: box.top + ((1 - y) / 2) * box.height,
    });
  }
  return { corners, depths };
}

/** The six faces as corner indexes, counterclockwise seen from outside the box. */
const FACES = [0, 1, 2].flatMap((axis) => {
  const a = 1 << axis;
  const b = 1 << (axis + 1) % 3;
  const c = 1 << (axis + 2) % 3;
  return [
    [a, a | b, a | b | c, a | c],
    [0, c, b | c, b],
  ];
});

/**
 * The box's edges, split into those on a face turned toward the viewer and
 * those behind, the corners of the face that shows most, for the handles, and
 * the object's own three axes.
 * Note: a mirrored object (negative scale) swaps front and back; flip the
 * sign by the matrix determinant if that comes up.
 */
export function boxOutline(corners: Point[]): {
  front: Array<[Point, Point]>;
  back: Array<[Point, Point]>;
  handles: Point[];
  /** From the middle of the box to the middle of its +X, +Y and +Z faces. */
  axes: Array<[Point, Point]>;
} {
  const facing = FACES.map((face) =>
    face.reduce((sum, from, i) => {
      const p = corners[from];
      const q = corners[face[(i + 1) % 4]];
      return sum + q.x * p.y - p.x * q.y;
    }, 0)
  );
  const onFront = (from: number, to: number) =>
    FACES.some((face, i) => facing[i] > 0.01 && face.includes(from) && face.includes(to));

  const front: Array<[Point, Point]> = [];
  const back: Array<[Point, Point]> = [];
  for (let from = 0; from < 8; from++) {
    for (const bit of [1, 2, 4]) {
      const to = from | bit;
      if (to !== from) (onFront(from, to) ? front : back).push([corners[from], corners[to]]);
    }
  }
  const nearest = FACES[facing.indexOf(Math.max(...facing))];
  const middle = (points: Point[]): Point => ({
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  });
  const centre = middle(corners);
  const axes = [1, 2, 4].map(
    (bit): [Point, Point] => [centre, middle(corners.filter((_, i) => i & bit))]
  );
  return { front, back, handles: nearest.map((i) => corners[i]), axes };
}

/** The upright rectangle around a box's corners. */
export function boxRect(corners: Point[]): DOMRect {
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return new DOMRect(left, top, Math.max(...xs) - left, Math.max(...ys) - top);
}

/**
 * How far from the camera a projected box is first met on the line of sight
 * through a viewport point, or null where the box is not drawn. Across a face
 * depth runs straight on screen for a camera without perspective (`flat`),
 * and its inverse does for one with.
 */
function depthAt(
  { corners, depths }: { corners: Point[]; depths: number[] },
  x: number,
  y: number,
  flat: boolean
): number | null {
  const cross = (o: Point, p: Point, qx: number, qy: number) =>
    (p.x - o.x) * (qy - o.y) - (p.y - o.y) * (qx - o.x);
  const scaled = (i: number) => (flat ? depths[i] : 1 / depths[i]);
  let nearest: number | null = null;
  for (const face of FACES) {
    const turns = face.map((from, i) => cross(corners[from], corners[face[(i + 1) % 4]], x, y));
    if (turns.every((t) => t === 0) || (turns.some((t) => t < 0) && turns.some((t) => t > 0))) continue;
    const [a, b, c] = face;
    const area = cross(corners[a], corners[b], corners[c].x, corners[c].y);
    if (Math.abs(area) < 1e-6) continue;
    const v = cross(corners[a], { x, y }, corners[c].x, corners[c].y) / area;
    const w = cross(corners[a], corners[b], x, y) / area;
    const value = (1 - v - w) * scaled(a) + v * scaled(b) + w * scaled(c);
    const depth = flat ? value : 1 / value;
    nearest = nearest === null ? depth : Math.min(nearest, depth);
  }
  return nearest;
}

const unseen = (material: ThreeMaterial) =>
  material.visible === false || material.colorWrite === false || material.depthWrite === false;

/**
 * The objects drawn at a viewport point, in every scene the canvas was drawn
 * with, the one in front first: a later pass is drawn over an earlier one, and
 * within a pass the one whose box is met first on the line of sight comes
 * first. A mesh stands for the scene's own child it is part of, so a model is
 * taken whole, as it was placed. Works in any three.js scene and needs no
 * raycaster.
 * Note: a mesh is hit where its box is drawn, not its triangles, so a
 * model can be taken through the empty corner of its box, or ahead of one
 * that stands inside its box; the caller steps through the rest. Test the
 * geometry's triangles against the ray when that is not good enough.
 * Note: a mesh that writes no colour or no depth is left out: shadow
 * casters, contact shadows and decals are not what anyone points at. That
 * leaves out additive particles and glass drawn the same way too.
 * Note: a scene that keeps every model under one root group gives that
 * root for all of them; step in by name when such a scene comes up.
 */
export function sceneObjectsAt(canvas: HTMLCanvasElement, x: number, y: number): ObjectHit[] {
  const hits: Array<ObjectHit & { pass: number; depth: number }> = [];
  const rect = canvas.getBoundingClientRect();
  const at = { x: x - rect.left, y: y - rect.top };
  let pass = 0;
  for (const [scene, camera] of views.get(canvas) ?? []) {
    pass++;
    const flat = camera.projectionMatrix?.elements[15] === 1;
    const visit = (node: ThreeObject, top: ThreeObject) => {
      if (node.visible === false) return;
      if (node.geometry && !(node.material && [node.material].flat().every(unseen))) {
        const box = projectBox({ canvas, camera, object: node });
        const depth = box && depthAt(box, x, y, flat);
        if (depth != null) hits.push({ canvas, camera, object: top, mesh: node, at, pass, depth });
      }
      for (const child of node.children) visit(child, top);
    };
    for (const child of scene.children) visit(child, child);
  }
  hits.sort((a, b) => b.pass - a.pass || a.depth - b.depth);
  const front = new Map<ThreeObject, ObjectHit>();
  for (const { pass: _pass, depth: _depth, ...hit } of hits) {
    if (!front.has(hit.object)) front.set(hit.object, hit);
  }
  return [...front.values()];
}

const DEG = 180 / Math.PI;
const round = (n: number, places: number) => Number(n.toFixed(places));

/**
 * Position, rotation and scale as they are drawn. An object whose matrix the
 * page writes itself keeps stale values in those three, so they are read back
 * out of the matrix.
 * Note: a mirrored matrix (negative scale) reads as a turn; three.js
 * flips the x scale by the determinant.
 */
export function readTransform(object: ThreeObject): ObjectTransform {
  if (object.matrixAutoUpdate === false) {
    const m = object.matrix.elements;
    const size = [0, 4, 8].map((i) => Math.hypot(m[i], m[i + 1], m[i + 2]) || 1);
    const m13 = Math.max(-1, Math.min(1, m[8] / size[2]));
    const level = Math.abs(m13) < 0.9999999;
    return {
      position: [round(m[12], 3), round(m[13], 3), round(m[14], 3)],
      rotation: [
        round(DEG * (level ? Math.atan2(-m[9] / size[2], m[10] / size[2]) : Math.atan2(m[6] / size[1], m[5] / size[1])), 1),
        round(DEG * Math.asin(m13), 1),
        round(level ? DEG * Math.atan2(-m[4] / size[1], m[0] / size[0]) : 0, 1),
      ],
      scale: [round(size[0], 3), round(size[1], 3), round(size[2], 3)],
    };
  }
  const { position, rotation, scale } = object;
  return {
    position: [round(position.x, 3), round(position.y, 3), round(position.z, 3)],
    rotation: [round(rotation.x * DEG, 1), round(rotation.y * DEG, 1), round(rotation.z * DEG, 1)],
    scale: [round(scale.x, 3), round(scale.y, 3), round(scale.z, 3)],
  };
}

export function writeTransform(
  picked: PickedObject,
  { position, rotation, scale }: ObjectTransform
): void {
  picked.object.position.set(position[0], position[1], position[2]);
  picked.object.rotation.set(rotation[0] / DEG, rotation[1] / DEG, rotation[2] / DEG);
  picked.object.scale.set(scale[0], scale[1], scale[2]);
  picked.redraw();
}

/** Remembers the object's exact transform and returns a function that puts it back. */
export function rememberTransform(picked: PickedObject): () => void {
  const { position, rotation, scale } = picked.object;
  const saved = [position, rotation, scale].map((v) => [v.x, v.y, v.z]);
  return () => {
    [position, rotation, scale].forEach((v, i) => v.set(saved[i][0], saved[i][1], saved[i][2]));
    picked.redraw();
  };
}

/** A JSX prop value: one number when `uniform` and all three agree, otherwise an array. */
export function propLiteral(values: Triple, uniform: boolean): string {
  const [x, y, z] = values.map((v) => round(v, 4));
  return uniform && x === y && y === z ? String(x) : `[${x}, ${y}, ${z}]`;
}

const sameTriple = (a: Triple, b: Triple) => a.every((v, i) => v === b[i]);

export function sameTransform(a: ObjectTransform, b: ObjectTransform): boolean {
  return (
    sameTriple(a.position, b.position) &&
    sameTriple(a.rotation, b.rotation) &&
    sameTriple(a.scale, b.scale)
  );
}

/** The Apply payload that writes `next` onto the object's JSX tag; only what differs from `base`. */
export function objectPayload(
  picked: PickedObject,
  base: ObjectTransform,
  next: ObjectTransform
): ApplyPayload {
  const radians = (degrees: Triple) => degrees.map((d) => d / DEG) as Triple;
  const changes: StyleChange[] = [];
  if (!sameTriple(base.position, next.position)) {
    changes.push({
      property: 'position',
      oldValue: propLiteral(base.position, false),
      newValue: propLiteral(next.position, false),
    });
  }
  if (!sameTriple(base.rotation, next.rotation)) {
    changes.push({
      property: 'rotation',
      oldValue: propLiteral(radians(base.rotation), false),
      newValue: propLiteral(radians(next.rotation), false),
    });
  }
  if (!sameTriple(base.scale, next.scale)) {
    changes.push({
      property: 'scale',
      oldValue: propLiteral(base.scale, true),
      newValue: propLiteral(next.scale, true),
    });
  }
  return {
    schemaVersion: 1,
    elementSelector: getCssSelector(picked.canvas),
    sourceFile: picked.sourceFile,
    lineNumber: picked.lineNumber,
    targetScope: 'this-instance',
    state: 'normal',
    stylingSystem: 'jsx-props',
    changes,
  };
}

if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  watchThreeScenes(window as { __THREE_DEVTOOLS__?: EventTarget });
}
