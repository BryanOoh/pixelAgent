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
  matrix: { elements: number[] };
  matrixWorld: Matrix;
  matrixWorldNeedsUpdate?: boolean;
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
  /** `variable@file:line` of the `new` that made it, stamped by the source plugin in plain three.js code. */
  paMade?: string;
}

type ThreeMaterial = LookObject & { colorWrite?: boolean; depthWrite?: boolean };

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
  autoClear: boolean;
  clearDepth(): void;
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
  /** Null for an object that is not written in JSX: its changes are copied for the agent, not written. */
  sourceFile: string | null;
  lineNumber: number | null;
  /** The mesh of the object that was pointed at, when the pick was by box. */
  part?: string;
  /** The mesh that was pointed at, whose material is listed first. */
  mesh?: ThreeObject;
  /** Where plain three.js code made it, or, when `around` is set, the closest object around it. */
  made?: Made & { around: boolean };
  /** Asks a scene that only draws on demand to draw again. */
  redraw: () => void;
}

const views = new WeakMap<HTMLCanvasElement, Map<ThreeScene, ThreeCamera>>();
/** The renderer of each canvas, how many passes it has drawn, and whether a draw of ours is waiting. */
const pages = new WeakMap<HTMLCanvasElement, { renderer: ThreeRenderer; draws: number; waiting: boolean }>();

/**
 * Draws the canvas's latest frame again at the next frame, unless the page
 * draws by then: a page that draws only when its own values change does not
 * know a previewed transform changed.
 * Note: the passes are drawn the way an overlay pass usually is, each
 * after the first over the one before with the depth cleared. A page that
 * composes its frame another way (render targets, post-processing) shows our
 * draw without that until its own next draw; skip the redraw for such a
 * canvas if one comes up.
 */
function drawAgain(canvas: HTMLCanvasElement): void {
  const page = pages.get(canvas);
  if (!page || page.waiting) return;
  const seen = page.draws;
  page.waiting = true;
  requestAnimationFrame(() => {
    page.waiting = false;
    if (page.draws !== seen) return;
    const { renderer } = page;
    const { autoClear } = renderer;
    [...(views.get(canvas) ?? [])].forEach(([scene, camera], pass) => {
      if (pass > 0) {
        renderer.autoClear = false;
        renderer.clearDepth();
      }
      renderer.render(scene, camera);
    });
    renderer.autoClear = autoClear;
  });
}

/**
 * Remembers every scene and camera a canvas was drawn with in its latest
 * frame, in drawing order. three.js announces every renderer it constructs on
 * `__THREE_DEVTOOLS__`, so this has to run before the app creates its renderer
 * and needs nothing declared in the app. A frame is the passes drawn before
 * the running task ends; a scene drawn twice in it keeps its last camera.
 * Every draw first puts what is being previewed back on its objects.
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
    const page = { renderer, draws: 0, waiting: false };
    pages.set(renderer.domElement, page);
    let drawing = false;
    renderer.render = function (scene, camera) {
      page.draws++;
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
      holdPreviews();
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

/**
 * A pick by box as Edit mode takes it, in a scene that is not written in JSX.
 * Null where the mesh is inside an object with a JSX line: those are picked by
 * ray, with their source.
 * A change is drawn by asking react-three-fiber for a frame, or by drawing
 * the page's latest frame again.
 */
export function pickedFromHit({ at: _at, mesh, ...target }: ObjectHit): PickedObject | null {
  let root: ThreeScene = mesh;
  for (let node: ThreeObject | null = mesh; node; node = node.parent) {
    if (node.paSrc) return null;
    root = node;
  }
  const { object } = target;
  const own = readMade(object);
  let maker = own;
  for (let node = object.parent; node && !maker; node = node.parent) maker = readMade(node);
  return {
    ...target,
    mesh,
    path: [object],
    label: object.name || own?.name || object.type,
    made: maker ? { ...maker, around: !own } : undefined,
    tagName: object.type,
    sourceFile: null,
    lineNumber: null,
    part: mesh === object ? undefined : mesh.name || mesh.type,
    redraw: () => {
      root.__r3f?.root?.getState().invalidate?.();
      drawAgain(target.canvas);
    },
  };
}

interface Made {
  /** The variable it was assigned to, or its class. */
  name: string;
  /** `file:line` */
  at: string;
}

function readMade(object: Pick<ThreeObject, 'paMade'>): Made | null {
  const [name, at] = object.paMade?.split('@') ?? [];
  return at ? { name, at } : null;
}

export function readSource(
  object: ThreeObject
): { label: string; tagName: string; sourceFile: string; lineNumber: number } | null {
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

/**
 * The corners of `objectBox`, and how far in front of the camera each one is.
 * Previewed transforms are put back first: a page that places its objects
 * every frame but draws only on a change leaves them at its own values
 * between draws, which is not where they are drawn.
 */
function projectBox({ canvas, camera, object }: SceneObject): { corners: Point[]; depths: number[] } | null {
  const { matrixWorldInverse, projectionMatrix } = camera;
  if (!matrixWorldInverse || !projectionMatrix) return null;
  holdPreviews();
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

/** The matrix three.js composes from a position, a rotation in degrees around x, y, z and a scale. */
function composeMatrix({ position, rotation, scale }: ObjectTransform): number[] {
  const [x, y, z] = rotation.map((degrees) => degrees / DEG);
  const [a, b, c, d, e, f] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  const turned = [c * e, a * f + b * e * d, b * f - a * e * d, -c * f, a * e - b * f * d, b * e + a * f * d, d, -b * c, a * c];
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...position, 1];
  turned.forEach((v, i) => {
    m[Math.floor(i / 3) * 4 + (i % 3)] = v * scale[Math.floor(i / 3)];
  });
  return m;
}

/** The transforms being previewed: written again before every draw, since a page may place its objects in code each frame. */
const held = new Map<ThreeObject, ObjectTransform>();
/** The same for materials and lights: only the values that were changed, so the page keeps the others. */
const heldLooks = new Map<LookObject, Look>();
const pagePlaced = new WeakSet<object>();
let placedCount = 0;

function notePlaced(object: object): void {
  if (pagePlaced.has(object)) return;
  pagePlaced.add(object);
  placedCount++;
}

/** How many objects, materials and lights the page was seen to set in code: a payload names it, so it is built again when this grows. */
export const pagePlacedCount = () => placedCount;

/** Whether the object no longer has the transform that was written to it. */
function pageWrote(object: ThreeObject, { position, rotation, scale }: ObjectTransform): boolean {
  if (object.matrixAutoUpdate === false) {
    return composeMatrix({ position, rotation, scale }).some((v, i) => v !== object.matrix.elements[i]);
  }
  const differs = (v: Vec3, [x, y, z]: number[]) => v.x !== x || v.y !== y || v.z !== z;
  return (
    differs(object.position, position) ||
    differs(object.rotation, rotation.map((degrees) => degrees / DEG)) ||
    differs(object.scale, scale)
  );
}

/** An object whose matrix the page writes itself ignores position, rotation and scale, so its matrix is written. */
function place(object: ThreeObject, transform: ObjectTransform): void {
  if (object.matrixAutoUpdate === false) {
    composeMatrix(transform).forEach((v, i) => {
      object.matrix.elements[i] = v;
    });
    object.matrixWorldNeedsUpdate = true;
    return;
  }
  const { position, rotation, scale } = transform;
  object.position.set(position[0], position[1], position[2]);
  object.rotation.set(rotation[0] / DEG, rotation[1] / DEG, rotation[2] / DEG);
  object.scale.set(scale[0], scale[1], scale[2]);
}

/** Puts every previewed value back on its object, and notes the objects the page had written to since. */
function holdPreviews(): void {
  for (const [object, shown] of held) {
    if (!pageWrote(object, shown)) continue;
    notePlaced(object);
    place(object, shown);
  }
  for (const [object, shown] of heldLooks) {
    const now = readLook(object);
    const keys = Object.keys(shown) as Array<keyof Look>;
    if (keys.every((key) => String(now[key]) === String(shown[key]))) continue;
    notePlaced(object);
    writeLook(object, shown);
  }
}

/** Shows the transform on the page and keeps it there, whatever the page writes, until it is released. */
export function writeTransform(picked: PickedObject, transform: ObjectTransform): void {
  held.set(picked.object, transform);
  place(picked.object, transform);
  picked.redraw();
}

/** Stops keeping a previewed transform on the object, leaving the object as it is. */
export function releaseTransform(object: ThreeObject): void {
  held.delete(object);
}

/** Whether the page was seen to place the object in code while a change to it was previewed. */
export function pagePlaces(object: ThreeObject | LookObject): boolean {
  return pagePlaced.has(object);
}

/** Remembers the object's exact transform and returns a function that puts it back and lets the page have it again. */
export function rememberTransform(picked: PickedObject): () => void {
  const { object } = picked;
  if (object.matrixAutoUpdate === false) {
    const elements = [...object.matrix.elements];
    return () => {
      held.delete(object);
      elements.forEach((v, i) => {
        object.matrix.elements[i] = v;
      });
      object.matrixWorldNeedsUpdate = true;
      picked.redraw();
    };
  }
  const { position, rotation, scale } = object;
  const saved = [position, rotation, scale].map((v) => [v.x, v.y, v.z]);
  return () => {
    held.delete(object);
    [position, rotation, scale].forEach((v, i) => v.set(saved[i][0], saved[i][1], saved[i][2]));
    picked.redraw();
  };
}

/** A direction in the scene as the object's parent has it, for a parent that is itself moved, turned or scaled. */
function inParent(m: ArrayLike<number>, [x, y, z]: number[]): Triple {
  const [a, d, g, , b, e, h, , c, f, i] = Array.from(m);
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return [
    (x * (e * i - f * h) - b * (y * i - f * z) + c * (y * h - e * z)) / det,
    (a * (y * i - f * z) - x * (d * i - f * g) + c * (d * z - y * g)) / det,
    (a * (e * z - y * h) - b * (d * z - y * g) + x * (d * h - e * g)) / det,
  ];
}

/**
 * How far the object's position goes for one pixel to the right and for one
 * pixel down on screen, staying at its distance from the camera.
 */
export function dragAxes({ canvas, camera, object }: SceneObject): { right: Triple; down: Triple } | null {
  const v = camera.matrixWorldInverse?.elements;
  const p = camera.projectionMatrix?.elements;
  if (!v || !p || !object.parent) return null;
  const { width, height } = canvas.getBoundingClientRect();
  const w = object.matrixWorld.elements;
  const depth = p[15] === 1 ? 1 : -(v[2] * w[12] + v[6] * w[13] + v[10] * w[14] + v[14]);
  const perX = (2 * depth) / (width * p[0]);
  const perY = (2 * depth) / (height * p[5]);
  const parent = object.parent.matrixWorld.elements;
  return {
    right: inParent(parent, [v[0] * perX, v[4] * perX, v[8] * perX]),
    down: inParent(parent, [-v[1] * perY, -v[5] * perY, -v[9] * perY]),
  };
}

interface Box {
  low: number[];
  high: number[];
}

/** The box around what an object and its children draw, along the scene's axes. */
function sceneBox(object: ThreeObject, own = false): Box | null {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  const visit = (node: ThreeObject) => {
    if (node.geometry) {
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      const { min, max } = node.geometry.boundingBox!;
      for (let i = 0; i < 8; i++) {
        const corner = [i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z];
        transformPoint(node.matrixWorld.elements, corner).forEach((v, axis) => {
          low[axis] = Math.min(low[axis], v);
          high[axis] = Math.max(high[axis], v);
        });
      }
    }
    if (!own) node.children.forEach(visit);
  };
  visit(object);
  return Number.isFinite(low[0]) ? { low, high } : null;
}

/** How deep into an object, as a part of its size, the surface it rests on may be. */
const REST_DEPTH = 0.25;
/** How far from the object, as a part of its largest side, a surface still counts as touched. */
const REST_GAP = 0.03;

/** The axis of the surface each object was first dragged along: a shelf let down to the desk still hangs on its wall. */
const restAxes = new WeakMap<ThreeObject, number>();

/**
 * The surface an object stands on, or else hangs on: the largest mesh whose
 * face touches the object's and is at least as wide as it both ways.
 * Note: boxes along the scene's axes, so a sloped floor or a turned wall
 * is not found and the object is dragged facing the camera.
 */
function restsOn(object: ThreeObject, box: Box): { axis: number; surface: Box } | null {
  let root = object;
  while (root.parent) root = root.parent;
  const surfaces: Box[] = [];
  const visit = (node: ThreeObject) => {
    if (node === object || node.visible === false) return;
    const drawn = node.geometry && !(node.material && [node.material].flat().every(unseen));
    const around = drawn && sceneBox(node, true);
    if (around) surfaces.push(around);
    node.children.forEach(visit);
  };
  visit(root);
  const size = (of: Box, axis: number) => of.high[axis] - of.low[axis];
  const gap = REST_GAP * Math.max(size(box, 0), size(box, 1), size(box, 2));
  for (const axis of [restAxes.get(object) ?? 1, 1, 2, 0]) {
    const [a, b] = [0, 1, 2].filter((other) => other !== axis);
    const depth = REST_DEPTH * size(box, axis);
    const touches = (s: Box) => {
      const under = box.low[axis] - s.high[axis];
      const over = s.low[axis] - box.high[axis];
      return (under <= gap && under >= -depth) || (over <= gap && over >= -depth);
    };
    const wide = (s: Box, along: number) => {
      const middle = (box.low[along] + box.high[along]) / 2;
      return size(s, along) >= size(box, along) && s.low[along] <= middle && s.high[along] >= middle;
    };
    const area = (s: Box) => size(s, a) * size(s, b);
    const [surface] = surfaces
      .filter((s) => touches(s) && wide(s, a) && wide(s, b))
      .sort((s, t) => area(t) - area(s));
    if (surface) {
      if (!restAxes.has(object)) restAxes.set(object, axis);
      return { axis, surface };
    }
  }
  return null;
}

/** The least slope a surface is dragged along as: seen edge-on, one pixel would be a very long way. */
const MIN_SLOPE = 0.15;

/**
 * How far the object's position goes for a drag of so many pixels to the right
 * and down. An object that rests on a surface slides along it and stays within
 * its edges; any other moves in the plane that faces the camera.
 * Note: into the distance the way per pixel stays the one at the start of
 * the drag, so the object runs a little off the pointer instead of racing off
 * at the horizon; toward the camera it is exact.
 */
export function dragPath({
  canvas,
  camera,
  object,
}: SceneObject): ((right: number, down: number) => Triple) | null {
  const v = camera.matrixWorldInverse?.elements;
  const p = camera.projectionMatrix?.elements;
  if (!v || !p || !object.parent) return null;
  holdPreviews();
  object.updateWorldMatrix?.(true, true);
  const { width, height } = canvas.getBoundingClientRect();
  const at = transformPoint(v, Array.from(object.matrixWorld.elements).slice(12, 15));
  const flat = p[15] === 1;
  const depth = flat ? 1 : -at[2];
  const ray = flat ? [0, 0, -1] : [at[0] / depth, at[1] / depth, -1];
  const box = sceneBox(object);
  const rest = box && restsOn(object, box);
  const normal = rest ? [v[rest.axis * 4], v[rest.axis * 4 + 1], v[rest.axis * 4 + 2]] : [0, 0, 1];
  const facing = normal[0] * ray[0] + normal[1] * ray[1] + normal[2] * ray[2];
  const slope = Math.sign(facing || 1) * Math.max(Math.abs(facing), MIN_SLOPE);
  const wayFor = (x: number, y: number) => {
    const turn = normal[0] * x + normal[1] * y;
    const nearer = flat ? 1 : facing / (facing + turn);
    const scale = depth * (nearer > 0 && nearer < 1 ? nearer : 1);
    const [a, b, c] = [x, y, 0].map((n, i) => (n - (ray[i] * turn) / slope) * scale);
    return [0, 1, 2].map((i) => (i === rest?.axis ? 0 : v[i * 4] * a + v[i * 4 + 1] * b + v[i * 4 + 2] * c));
  };
  const parent = object.parent.matrixWorld.elements;
  return (right, down) =>
    inParent(
      parent,
      wayFor((2 * right) / (width * p[0]), (-2 * down) / (height * p[5])).map((way, i) => {
        if (!rest || !box || i === rest.axis) return way;
        const least = Math.min(0, rest.surface.low[i] - box.low[i]);
        const most = Math.max(0, rest.surface.high[i] - box.high[i]);
        return Math.min(most, Math.max(least, way));
      })
    );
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

/**
 * The Apply payload that writes `next` onto the object's JSX tag; only what
 * differs from `base`. Without a JSX line the selector names the object, and
 * the mesh that was pointed at, for the agent, and says when the page places
 * the object in code, which is then where the change belongs.
 */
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
  const canvas = getCssSelector(picked.canvas);
  const part = picked.part ? ` (mesh "${picked.part}")` : '';
  const placed = pagePlaces(picked.object) ? ', which the page places in code every frame' : '';
  const { made } = picked;
  const maker = made ? `, ${made.around ? 'inside' : 'made as'} \`${made.name}\`` : '';
  return {
    schemaVersion: 1,
    elementSelector: picked.sourceFile ? canvas : `${canvas} object "${picked.label}"${part}${maker}${placed}`,
    sourceFile: picked.sourceFile,
    lineNumber: picked.lineNumber,
    ...(made && !picked.sourceFile ? { madeAt: made.at } : {}),
    targetScope: 'this-instance',
    state: 'normal',
    stylingSystem: 'jsx-props',
    changes,
  };
}

if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  watchThreeScenes(window as { __THREE_DEVTOOLS__?: EventTarget });
}

interface ThreeColor {
  r: number;
  g: number;
  b: number;
  set(value: string): unknown;
  getHexString(): string;
}

const LOOK_COLOURS = ['color', 'emissive'] as const;
const LOOK_NUMBERS = ['roughness', 'metalness', 'opacity', 'emissiveIntensity', 'intensity'] as const;

interface NamedParent {
  name: string;
  parent?: NamedParent | null;
}

/** The parts of a three.js material or light this file reads. */
export type LookObject = Pick<ThreeObject, 'uuid' | 'name' | 'type' | 'paSrc' | 'paMade'> &
  Partial<Record<(typeof LOOK_COLOURS)[number], ThreeColor>> &
  Partial<Record<(typeof LOOK_NUMBERS)[number], number>> & {
    transparent?: boolean;
    needsUpdate?: boolean;
    visible?: boolean;
    position?: Vec3;
    isLight?: boolean;
    isAmbientLight?: boolean;
    parent?: NamedParent | null;
    /** A directional light shines from its position toward this. */
    target?: { position: Vec3 };
  };

/**
 * What a material or light looks like, with only the values it has: colours as
 * `#rrggbb`. `transparent` follows opacity, since three.js draws an opacity
 * below 1 only on a transparent material. `position` is where a light that
 * has a direction stands; an ambient light has none.
 */
export type Look = Partial<Record<(typeof LOOK_COLOURS)[number], string>> &
  Partial<Record<(typeof LOOK_NUMBERS)[number], number>> & {
    transparent?: boolean;
    position?: Triple;
    /** A light only: whether it is switched on. */
    visible?: boolean;
  };

export interface LookTarget {
  kind: 'material' | 'light';
  object: LookObject;
  label: string;
  /** The JSX tag it was written as, or its three.js type when it has no JSX line. */
  tagName: string;
  /** Null for a material or light that is not written in JSX, such as one from a loaded model. */
  sourceFile: string | null;
  lineNumber: number | null;
}

function lookTarget(kind: LookTarget['kind'], object: LookObject): LookTarget {
  const source = object.paSrc?.match(/^(\w+)@(.*):(\d+)$/);
  return {
    kind,
    object,
    label: object.name || readMade(object)?.name || object.type,
    tagName: source?.[1] ?? object.type,
    sourceFile: source?.[2] ?? null,
    lineNumber: source ? Number(source[3]) : null,
  };
}

type SceneNode = ThreeObject & LookObject;

/** The materials the object is drawn with and the lights of the scene it is in. */
export function lookTargets(object: ThreeObject, mesh = object): { materials: LookTarget[]; lights: LookTarget[] } {
  const walk = (node: SceneNode, visit: (node: SceneNode) => void) => {
    visit(node);
    node.children.forEach((child) => walk(child, visit));
  };
  const materials = new Set<LookObject>([mesh.material ?? []].flat());
  walk(object, (node) => [node.material ?? []].flat().forEach((m) => materials.add(m)));
  let root = object;
  while (root.parent) root = root.parent;
  const lights: LookObject[] = [];
  walk(root, (node) => {
    if (node.isLight) lights.push(node);
  });
  const unnamed = (type: string) => lights.filter((l) => !l.name && l.type === type);
  return {
    materials: [...materials].map((m) => lookTarget('material', m)),
    lights: lights.map((l) => {
      const alike = l.name ? [] : unnamed(l.type);
      const target = lookTarget('light', l);
      return alike.length > 1 ? { ...target, label: `${target.label} ${alike.indexOf(l) + 1}` } : target;
    }),
  };
}

const hexOf = (colour: ThreeColor) => `#${colour.getHexString()}`;

export function readLook(object: LookObject): Look {
  const look: Look = {};
  for (const key of LOOK_COLOURS) {
    const colour = object[key];
    if (colour) look[key] = hexOf(colour);
  }
  for (const key of LOOK_NUMBERS) {
    const value = object[key];
    if (typeof value === 'number') look[key] = round(value, 3);
  }
  if (look.opacity !== undefined) look.transparent = !!object.transparent;
  if (object.isLight) look.visible = object.visible !== false;
  const { position } = object;
  if (position && object.isLight && !object.isAmbientLight) {
    look.position = [round(position.x, 3), round(position.y, 3), round(position.z, 3)];
  }
  return look;
}

/** Writes the values that differ from what the object shows, so an untouched one keeps its exact value. */
export function writeLook(object: LookObject, look: Look): void {
  const shown = readLook(object);
  for (const key of LOOK_COLOURS) {
    const value = look[key];
    if (value !== undefined && value !== shown[key]) object[key]!.set(value);
  }
  for (const key of LOOK_NUMBERS) {
    const value = look[key];
    if (value !== undefined && value !== shown[key]) object[key] = value;
  }
  if (look.transparent !== undefined && look.transparent !== shown.transparent) {
    object.transparent = look.transparent;
    object.needsUpdate = true;
  }
  if (look.position && shown.position && !sameTriple(look.position, shown.position)) {
    object.position!.set(...look.position);
  }
  if (look.visible !== undefined && look.visible !== shown.visible) object.visible = look.visible;
}

/** Shows the look and keeps what differs from `base` there, whatever the page writes, until it is released. */
export function previewLook(object: LookObject, base: Look, next: Look): void {
  const changed = Object.entries(next).filter(
    ([key, value]) => String(value) !== String(base[key as keyof Look])
  );
  if (changed.length > 0) heldLooks.set(object, Object.fromEntries(changed));
  else heldLooks.delete(object);
  writeLook(object, next);
}

/** Stops keeping a previewed look on the object, leaving the object as it is. */
export function releaseLook(object: LookObject): void {
  heldLooks.delete(object);
}

/** Remembers the exact look and returns a function that puts it back and lets the page have it again. */
export function rememberLook(object: LookObject, redraw: () => void): () => void {
  const colours = LOOK_COLOURS.flatMap((key) => {
    const colour = object[key];
    return colour ? [{ colour, r: colour.r, g: colour.g, b: colour.b }] : [];
  });
  const numbers = LOOK_NUMBERS.map((key) => object[key]);
  const { transparent, position, visible } = object;
  const place = position && ([position.x, position.y, position.z] as Triple);
  return () => {
    heldLooks.delete(object);
    if (place) position.set(...place);
    if (object.isLight) object.visible = visible;
    for (const { colour, r, g, b } of colours) Object.assign(colour, { r, g, b });
    LOOK_NUMBERS.forEach((key, i) => {
      if (numbers[i] !== undefined) object[key] = numbers[i];
    });
    if (object.transparent !== transparent) {
      object.transparent = transparent;
      object.needsUpdate = true;
    }
    redraw();
  };
}

/**
 * The Apply payload that writes `next` onto the material's or light's JSX tag;
 * only what differs from `base`. Without a JSX line there is no source to
 * name, so the selector says which material or light it is for the agent. A
 * light with no name of its own also gets where the source put it and the
 * nearest parent that has a name: "PointLight 2" is not in the source, and
 * one line of a loop can make several lights.
 */
export function lookPayload(
  picked: PickedObject,
  target: LookTarget,
  base: Look,
  next: Look
): ApplyPayload {
  const keys = [...LOOK_COLOURS, ...LOOK_NUMBERS, 'transparent', 'visible'] as const;
  const canvas = getCssSelector(picked.canvas);
  const made = readMade(target.object);
  const around = target.kind === 'material' ? picked.made : undefined;
  const from = made ?? around;
  const maker = from ? `, ${made ? 'made as' : 'inside'} \`${from.name}\`` : '';
  const placed = pagePlaces(target.object) ? ', which the page sets in code every frame' : '';
  const changes: StyleChange[] = keys
    .filter((key) => next[key] !== base[key])
    .map((key) => ({ property: key, oldValue: String(base[key]), newValue: String(next[key]) }));
  if (base.position && next.position && !sameTriple(base.position, next.position)) {
    changes.push({
      property: 'position',
      oldValue: propLiteral(base.position, false),
      newValue: propLiteral(next.position, false),
    });
  }
  let parent = target.object.parent;
  while (parent && !parent.name) parent = parent.parent;
  const where =
    target.kind === 'material'
      ? ` in "${picked.label}"`
      : target.object.name
        ? ''
        : `${base.position ? ` at ${propLiteral(base.position, false)}` : ''}${parent ? ` in "${parent.name}"` : ''}`;
  return {
    schemaVersion: 1,
    elementSelector: target.sourceFile
      ? canvas
      : `${canvas} ${target.kind} "${target.label}"${where}${maker}${placed}`,
    sourceFile: target.sourceFile,
    lineNumber: target.lineNumber,
    ...(from && !target.sourceFile ? { madeAt: from.at } : {}),
    targetScope: 'this-instance',
    state: 'normal',
    stylingSystem: 'jsx-props',
    changes,
  };
}

/**
 * The point a light turns around: its target for a directional light, which
 * shines the same way on everything, otherwise the picked object.
 * Note: positions are taken as world space; a light or target inside a
 * moved or turned group needs its parent's matrix applied.
 */
export function lightCentre(picked: PickedObject, light: LookObject): Triple {
  const target = light.target?.position;
  if (target) return [target.x, target.y, target.z];
  const m = picked.object.matrixWorld.elements;
  return [m[12] ?? 0, m[13] ?? 0, m[14] ?? 0];
}

/** A light's place around its centre as the panel shows it, with Y up. */
export interface LightOrbit {
  /** Degrees around the centre, 0 toward +Z. */
  angle: number;
  height: number;
  /** Level distance from the centre. */
  distance: number;
}

export function readOrbit(centre: Triple, position: Triple): LightOrbit {
  const [x, y, z] = position.map((v, i) => v - centre[i]);
  return { angle: Math.atan2(x, z) * DEG, height: y, distance: Math.hypot(x, z) };
}

export function orbitPosition(centre: Triple, { angle, height, distance }: LightOrbit): Triple {
  return [
    round(centre[0] + Math.sin(angle / DEG) * distance, 3) + 0,
    round(centre[1] + height, 3) + 0,
    round(centre[2] + Math.cos(angle / DEG) * distance, 3) + 0,
  ];
}

/**
 * The circle a light's handle moves in: around the picked object's box on
 * screen, but no wider than the canvas, so the handles of a big object stay in
 * view.
 */
export function lightBall(
  { canvas }: Pick<PickedObject, 'canvas'>,
  box: Point[]
): { centre: Point; radius: number } {
  const centre = {
    x: box.reduce((sum, p) => sum + p.x, 0) / box.length,
    y: box.reduce((sum, p) => sum + p.y, 0) / box.length,
  };
  const reach = Math.max(...box.map((p) => Math.hypot(p.x - centre.x, p.y - centre.y)));
  const { width, height } = canvas.getBoundingClientRect();
  const fits = Math.min(width, height) / 2 - 16;
  return { centre, radius: fits > 60 ? Math.min(reach + 28, fits) : reach + 28 };
}

/**
 * Where a light's tag goes: the direction the light comes from as the camera
 * sees it, on a ball around the picked object. A light from the side is on the
 * rim; one in front of or behind the object is toward the middle.
 */
export function lightMarker(
  picked: PickedObject,
  box: Point[],
  light: LookObject,
  position: Triple
): (Point & { behind: boolean }) | null {
  const m = picked.camera.matrixWorldInverse?.elements;
  const [x, y, z] = position.map((v, i) => v - lightCentre(picked, light)[i]);
  const length = Math.hypot(x, y, z);
  if (!m || length === 0) return null;
  const { centre, radius } = lightBall(picked, box);
  return {
    x: centre.x + ((m[0] * x + m[4] * y + m[8] * z) / length) * radius,
    y: centre.y - ((m[1] * x + m[5] * y + m[9] * z) / length) * radius,
    behind: m[2] * x + m[6] * y + m[10] * z < 0,
  };
}

/**
 * The light's position at the same distance from its centre, in a direction
 * given as the camera sees it: x to the right, y up, z toward the viewer.
 */
export function lightPositionToward(
  picked: PickedObject,
  light: LookObject,
  position: Triple,
  toward: Triple
): Triple {
  const m = picked.camera.matrixWorldInverse?.elements;
  if (!m) return position;
  const origin = lightCentre(picked, light);
  const distance = Math.hypot(...position.map((v, i) => v - origin[i]));
  const length = Math.hypot(...toward) || 1;
  const [x, y, z] = toward.map((v) => (v / length) * distance);
  return [
    round(origin[0] + m[0] * x + m[1] * y + m[2] * z, 3),
    round(origin[1] + m[4] * x + m[5] * y + m[6] * z, 3),
    round(origin[2] + m[8] * x + m[9] * y + m[10] * z, 3),
  ];
}

/**
 * The light's position with its tag dragged to a viewport point. `behind`
 * says which half of the ball the point is on.
 */
export function lightPositionAt(
  picked: PickedObject,
  box: Point[],
  light: LookObject,
  position: Triple,
  point: Point,
  behind: boolean
): Triple {
  const { centre, radius } = lightBall(picked, box);
  let x = (point.x - centre.x) / radius;
  let y = -(point.y - centre.y) / radius;
  const off = Math.hypot(x, y);
  if (off > 1) [x, y] = [x / off, y / off];
  const z = Math.sqrt(Math.max(0, 1 - x * x - y * y)) * (behind ? -1 : 1);
  return lightPositionToward(picked, light, position, [x, y, z]);
}

/** The camera's angle around a point, in a light orbit's degrees, read back from its view matrix. */
function viewAngle({ camera }: PickedObject, centre: Triple): number {
  const m = camera.matrixWorldInverse?.elements;
  if (!m) return 0;
  const x = -(m[0] * m[12] + m[1] * m[13] + m[2] * m[14]);
  const z = -(m[8] * m[12] + m[9] * m[13] + m[10] * m[14]);
  return Math.atan2(x - centre[0], z - centre[2]) * DEG;
}

/** How far the picked object's front is turned from facing the camera, in degrees, seen from above. */
export function frontOnMap(picked: PickedObject): number {
  const m = picked.object.matrixWorld.elements;
  const centre: Triple = [m[12] ?? 0, m[13] ?? 0, m[14] ?? 0];
  return Math.atan2(m[8] ?? 0, m[10] ?? 1) * DEG - viewAngle(picked, centre);
}

/** A light's direction as the dome shows it: degrees round from the camera, degrees up, and how far. */
export interface LightAim {
  around: number;
  up: number;
  distance: number;
}

export function readAim(picked: PickedObject, light: LookObject, position: Triple): LightAim {
  const centre = lightCentre(picked, light);
  const { angle, height, distance } = readOrbit(centre, position);
  const around = angle - viewAngle(picked, centre);
  return {
    around: ((((around + 180) % 360) + 360) % 360) - 180,
    up: Math.atan2(height, distance) * DEG,
    distance: Math.hypot(height, distance),
  };
}

export function aimPosition(picked: PickedObject, light: LookObject, { around, up, distance }: LightAim): Triple {
  const centre = lightCentre(picked, light);
  return orbitPosition(centre, {
    angle: around + viewAngle(picked, centre),
    height: Math.sin(up / DEG) * distance,
    distance: Math.cos(up / DEG) * distance,
  });
}

/**
 * How wide, tall and deep the picked object is along its own axes, in scene units.
 * Note: walks the geometry as `objectBox` does; share the walk if either changes.
 */
export function objectFootprint({
  object,
}: Pick<PickedObject, 'object'>): { width: number; height: number; depth: number } | null {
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
  const m = object.matrixWorld.elements;
  return {
    width: (high[0] - low[0]) * Math.hypot(m[0], m[1], m[2]),
    height: (high[1] - low[1]) * Math.hypot(m[4], m[5], m[6]),
    depth: (high[2] - low[2]) * Math.hypot(m[8], m[9], m[10]),
  };
}

/**
 * The move for a drag on one of the object's own axes: the change to its
 * position for a pointer that went `dx` right and `dy` down, along that axis
 * only. Null for an axis that points at the camera, which a drag on screen
 * cannot follow.
 */
export function alongAxis(picked: SceneObject, axis: number): ((dx: number, dy: number) => Triple) | null {
  const screen = dragAxes(picked);
  const m = picked.object.matrix.elements;
  const length = Math.hypot(m[axis * 4], m[axis * 4 + 1], m[axis * 4 + 2]);
  if (!screen || !length) return null;
  const unit = [0, 1, 2].map((i) => m[axis * 4 + i] / length);
  const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  const sx = dot(unit, screen.right) / dot(screen.right, screen.right);
  const sy = dot(unit, screen.down) / dot(screen.down, screen.down);
  const reach = sx * sx + sy * sy;
  if (reach * dot(screen.right, screen.right) < 0.02) return null;
  return (dx, dy) => unit.map((v) => (v * (dx * sx + dy * sy)) / reach) as Triple;
}

