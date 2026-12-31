/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import {
  boxOutline,
  alongAxis,
  aimPosition,
  dragAxes,
  dragPath,
  lightMarker,
  lightPositionAt,
  lightPositionToward,
  lookPayload,
  lookTargets,
  objectBox,
  objectPayload,
  orbitPosition,
  pagePlaces,
  pickedFromHit,
  pickThreeObject,
  previewLook,
  propLiteral,
  readAim,
  readLook,
  readOrbit,
  readTransform,
  sceneObjectsAt,
  watchThreeScenes,
  writeTransform,
  rememberLook,
  rememberTransform,
  type LookTarget,
  type ObjectHit,
  type ObjectTransform,
  type PickedObject,
  type ThreeObject,
} from './threeObject';

function node(name: string, extra: Partial<ThreeObject> = {}): ThreeObject {
  const vec = (v: number) => ({ x: v, y: v, z: v, set() {} });
  return {
    uuid: name,
    name,
    type: 'Group',
    parent: null,
    children: [],
    position: vec(0),
    rotation: vec(0),
    scale: vec(1),
    matrix: { elements: [] },
    matrixWorld: { elements: [] },
    ...extra,
  };
}

describe('pickThreeObject', () => {
  it('takes the outermost stamped object under the point, and a deeper one by depth', () => {
    const owner = node('shelf', { paSrc: 'primitive@src/Scene.tsx:22' });
    const part = node('row', { parent: owner, paSrc: 'group@src/Scene.tsx:23' });
    const book = node('book3', { parent: part });
    owner.children.push(part);
    part.children.push(book);
    const raycaster = { setFromCamera() {}, intersectObjects: () => [{ object: book }] };
    const scene = {
      ...node('scene'),
      isScene: true,
      children: [owner],
      __r3f: { root: { getState: () => ({ raycaster, invalidate() {} }) } },
    };
    const canvas = document.createElement('canvas');
    const renderer = { isWebGLRenderer: true, domElement: canvas, render(_scene: unknown, _camera: unknown) {} };
    const host: { __THREE_DEVTOOLS__?: EventTarget } = {};

    watchThreeScenes(host);
    host.__THREE_DEVTOOLS__!.dispatchEvent(new CustomEvent('observe', { detail: renderer }));
    expect(pickThreeObject(canvas, 10, 10)).toBeNull();
    renderer.render.call(renderer, scene, {});

    const picked = pickThreeObject(canvas, 10, 10)!;
    expect([
      picked.object,
      picked.tagName,
      picked.label,
      picked.sourceFile,
      picked.lineNumber,
    ]).toEqual([
      owner,
      'primitive',
      'shelf',
      'src/Scene.tsx',
      22,
    ]);

    expect(pickThreeObject(canvas, 10, 10, 1)!.object).toBe(part);
    expect(pickThreeObject(canvas, 10, 10, 5)!.object).toBe(part);

    const payload = objectPayload(
      picked,
      { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      { position: [0, 0, 0], rotation: [0, 30, 0], scale: [1, 1, 1] }
    );
    expect(payload.stylingSystem).toBe('jsx-props');
    expect(payload.changes).toEqual([
      { property: 'rotation', oldValue: '[0, 0, 0]', newValue: '[0, 0.5236, 0]' },
    ]);
  });

  it('writes a uniform scale as one number and anything else as an array', () => {
    expect(propLiteral([0.87, 0.87, 0.87], true)).toBe('0.87');
    expect(propLiteral([1, 0.5, 1], true)).toBe('[1, 0.5, 1]');
    expect(propLiteral([0, 0, 0], false)).toBe('[0, 0, 0]');
  });
});

describe('objectBox', () => {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const canvas = document.createElement('canvas');
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 200, 200);
  const pick = (z: number) => {
    const c = Math.SQRT1_2;
    const corner = (v: number) => ({ x: v, y: v, z: v, set() {} });
    const mesh = node('mesh', {
      matrix: { elements: identity },
      geometry: { boundingBox: { min: corner(-0.5), max: corner(0.5) }, computeBoundingBox() {} },
    });
    const object = node('group', {
      children: [mesh],
      matrixWorld: { elements: [c, c, 0, 0, -c, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
    });
    mesh.parent = object;
    const camera = {
      matrixWorldInverse: { elements: [...identity.slice(0, 14), z, 1] },
      projectionMatrix: { elements: identity },
    };
    return { canvas, object, camera } as unknown as Parameters<typeof objectBox>[0];
  };

  it('turns with the object and puts the handles on the face toward the viewer', () => {
    const { front, handles } = boxOutline(objectBox(pick(-5))!);
    const points = handles.map(({ x, y }) => `${Math.round(x)},${Math.round(y)}`).sort();
    expect(points).toEqual(['100,171', '100,29', '171,100', '29,100']);
    expect(front).toHaveLength(4);
  });

  it('draws nothing for an object that reaches behind the camera', () => {
    expect(objectBox(pick(0))).toBeNull();
  });
});

describe('light handles', () => {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const picked = {
    canvas: document.createElement('canvas'),
    object: node('disk', { matrixWorld: { elements: identity } }),
    camera: { matrixWorldInverse: { elements: identity } },
    label: 'disk',
  } as unknown as PickedObject;
  const box = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ x: i & 1 ? 200 : 100, y: i & 2 ? 200 : 100 }));
  const light = { uuid: 'key', name: 'key', type: 'PointLight', isLight: true };

  it('puts the tag on the side the light comes from and moves the light with the tag', () => {
    const tag = lightMarker(picked, box, light, [-3, 0, 4])!;
    expect(tag.x).toBeLessThan(150);
    expect([tag.y, tag.behind]).toEqual([150, false]);

    const mirrored = { x: 300 - tag.x, y: tag.y };
    expect(lightPositionAt(picked, box, light, [-3, 0, 4], mirrored, false)).toEqual([3, 0, 4]);
    expect(lightPositionAt(picked, box, light, [-3, 0, 4], mirrored, true)).toEqual([3, 0, -4]);
    expect(lightPositionToward(picked, light, [-3, 0, 4], [0, 2, 0])).toEqual([0, 5, 0]);
  });

  it('reads a light as degrees round from the camera and degrees up, and places it from them', () => {
    const inFront = {
      ...picked,
      camera: { matrixWorldInverse: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -5, 1] } },
    } as unknown as PickedObject;
    expect(readAim(inFront, light, [3, 3, 0])).toMatchObject({ around: 90, up: 45 });
    expect(aimPosition(inFront, light, { around: 90, up: 45, distance: 4 })).toEqual([2.828, 2.828, 0]);

    const fromTheRight = {
      ...picked,
      camera: { matrixWorldInverse: { elements: [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, -5, 1] } },
    } as unknown as PickedObject;
    expect(Math.round(readAim(fromTheRight, light, [5, 0, 0]).around)).toBe(0);
    expect(aimPosition(fromTheRight, light, { around: 180, up: 0, distance: 4 })).toEqual([-4, 0, 0]);
  });

  it('reads a place as angle, height and distance, and writes a move as a position prop', () => {
    const orbit = readOrbit([1, 0, 0], [4, 2, 4]);
    expect([Math.round(orbit.angle), orbit.height, orbit.distance]).toEqual([37, 2, 5]);
    expect(orbitPosition([1, 0, 0], { ...orbit, height: 3 })).toEqual([4, 3, 4]);

    const target: LookTarget = {
      kind: 'light',
      object: light,
      label: 'key',
      tagName: 'pointLight',
      sourceFile: 'src/Scene.tsx',
      lineNumber: 9,
    };
    expect(
      lookPayload(picked, target, { intensity: 2, position: [-4, 5, 6] }, { intensity: 2, position: [3, 5, 6] })
        .changes
    ).toEqual([{ property: 'position', oldValue: '[-4, 5, 6]', newValue: '[3, 5, 6]' }]);

    const unnamed = { ...light, name: '', parent: { name: '', parent: { name: 'desk lamp', parent: null } } };
    expect(
      lookPayload(
        picked,
        { ...target, object: unnamed, label: 'PointLight 2', sourceFile: null, lineNumber: null },
        { intensity: 0, position: [-0.5, 1.3, 0.5] },
        { intensity: 0.8, position: [-0.5, 1.3, 0.5] }
      ).elementSelector
    ).toMatch(/ light "PointLight 2" at \[-0\.5, 1\.3, 0\.5\] in "desk lamp"$/);
  });

  it('numbers lights of one kind that have no name, so each can be told apart', () => {
    const node = (type: string, name = '') => ({ uuid: type + name, name, type, isLight: true, children: [] });
    const scene = {
      children: [node('PointLight'), node('SpotLight'), node('PointLight'), node('PointLight', 'lamp')],
    };
    expect(lookTargets(scene as never).lights.map((l) => l.label)).toEqual([
      'PointLight 1',
      'SpotLight',
      'PointLight 2',
      'lamp',
    ]);
  });
});

describe('sceneObjectsAt', () => {
  it('offers the models of every pass drawn to the canvas, the one in front first', async () => {
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const corner = (v: number) => ({ x: v, y: v, z: v, set() {} });
    const model = (name: string, half: number, z: number) => {
      const mesh = node(`${name}-body`, {
        matrixWorld: { elements: [...identity.slice(0, 14), z, 1] },
        geometry: { boundingBox: { min: corner(-half), max: corner(half) }, computeBoundingBox() {} },
      });
      const group = node(name, { children: [mesh] });
      mesh.parent = group;
      return group;
    };
    const far = model('far', 0.5, -2);
    const room = { ...node('room'), isScene: true, children: [far, model('near', 0.5, 0)] };
    const overlay = { ...node('overlay'), isScene: true, children: [model('case', 0.2, 0)] };
    const camera = {
      matrixWorldInverse: { elements: [...identity.slice(0, 14), -5, 1] },
      projectionMatrix: { elements: identity },
    };
    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 200, 200);
    const renderer = { isWebGLRenderer: true, domElement: canvas, render(_scene: unknown, _camera: unknown) {} };
    const host: { __THREE_DEVTOOLS__?: EventTarget } = {};
    watchThreeScenes(host);
    host.__THREE_DEVTOOLS__!.dispatchEvent(new CustomEvent('observe', { detail: renderer }));
    const names = (x: number, y: number) => sceneObjectsAt(canvas, x, y).map((hit) => hit.object.name);

    renderer.render.call(renderer, room, camera);
    renderer.render.call(renderer, overlay, camera);
    expect(names(100, 100)).toEqual(['case', 'near', 'far']);
    expect(names(60, 60)).toEqual(['near', 'far']);
    expect(sceneObjectsAt(canvas, 100, 100)[1].mesh.name).toBe('near-body');
    expect(names(10, 10)).toEqual([]);

    await Promise.resolve();
    far.visible = false;
    renderer.render.call(renderer, room, camera);
    expect(names(100, 100)).toEqual(['near']);
  });

  it('goes by what is met first at the pointer, and leaves out what draws no colour', () => {
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const vec = (x: number, y: number, z: number) => ({ x, y, z, set() {} });
    const mesh = (name: string, half: [number, number, number], matrixWorld: number[], material = {}) =>
      node(name, {
        type: 'Mesh',
        matrixWorld: { elements: matrixWorld },
        material: material as ThreeObject['material'],
        geometry: {
          boundingBox: { min: vec(-half[0], -half[1], -half[2]), max: vec(...half) },
          computeBoundingBox() {},
        },
      });
    const c = Math.cos(Math.PI / 3);
    const s = Math.sin(Math.PI / 3);
    const wall = mesh('wall', [0.9, 2, 0], [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
    const lamp = mesh('lamp', [0.1, 0.1, 0.1], [...identity.slice(0, 12), 0, -0.5, -0.2, 1]);
    const caster = mesh('caster', [0.9, 0.9, 0.1], [...identity.slice(0, 14), 2, 1], { colorWrite: false });
    const scene = { ...node('room'), isScene: true, children: [wall, lamp, caster] };
    const camera = {
      matrixWorldInverse: { elements: [...identity.slice(0, 14), -5, 1] },
      projectionMatrix: { elements: identity },
    };
    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 200, 200);
    const renderer = { isWebGLRenderer: true, domElement: canvas, render(_scene: unknown, _camera: unknown) {} };
    const host: { __THREE_DEVTOOLS__?: EventTarget } = {};
    watchThreeScenes(host);
    host.__THREE_DEVTOOLS__!.dispatchEvent(new CustomEvent('observe', { detail: renderer }));
    renderer.render.call(renderer, scene, camera);

    expect(sceneObjectsAt(canvas, 100, 150).map((hit) => hit.object.name)).toEqual(['lamp', 'wall']);
    expect(sceneObjectsAt(canvas, 100, 60).map((hit) => hit.object.name)).toEqual(['wall']);
  });
});

describe('readTransform', () => {
  it('reads an object the page places by its matrix out of that matrix', () => {
    const c = 2 * Math.cos(Math.PI / 6);
    const s = 2 * Math.sin(Math.PI / 6);
    const placed = node('case', {
      matrixAutoUpdate: false,
      matrix: { elements: [c, 0, -s, 0, 0, 2, 0, 0, s, 0, c, 0, 1, 2, 3, 1] },
    });
    expect(readTransform(placed)).toEqual({
      position: [1, 2, 3],
      rotation: [0, 30, 0],
      scale: [2, 2, 2],
    });
  });
});

describe('objects that are not written in JSX', () => {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const canvas = document.createElement('canvas');
  canvas.className = 'room';
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 200, 100);
  const hitOn = (object: ThreeObject, mesh: ThreeObject) =>
    ({ canvas, camera: {}, object, mesh, at: { x: 0, y: 0 } }) as ObjectHit;

  it('takes a pick by box without a source and names the object and its mesh for the agent', () => {
    const body = node('body', { type: 'Mesh' });
    const disk = node('', { children: [body] });
    body.parent = disk;
    const picked = pickedFromHit(hitOn(disk, body))!;
    expect([picked.label, picked.part, picked.sourceFile]).toEqual(['Group', 'body', null]);

    const still: ObjectTransform = { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
    const payload = objectPayload(picked, still, { ...still, position: [1, 2, 0] });
    expect(payload.elementSelector).toBe('canvas.room object "Group" (mesh "body")');
    expect(payload.sourceFile).toBeNull();
    expect(payload.changes).toEqual([{ property: 'position', oldValue: '[0, 0, 0]', newValue: '[1, 2, 0]' }]);

    disk.paSrc = 'group@src/Scene.tsx:4';
    expect(pickedFromHit(hitOn(disk, body))).toBeNull();
  });

  it('says which variable made the object, or the closest one around it', () => {
    const shade = node('');
    const lamp = node('', { paMade: 'deskLamp@app/Room.tsx:646', children: [shade] });
    shade.parent = lamp;
    const still: ObjectTransform = { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
    const copied = (object: ThreeObject) =>
      objectPayload(pickedFromHit(hitOn(object, object))!, still, { ...still, position: [1, 0, 0] });

    expect(copied(lamp).elementSelector).toBe(
      'canvas.room object "deskLamp", made as `deskLamp`'
    );
    expect(copied(shade).elementSelector).toBe(
      'canvas.room object "Group", inside `deskLamp`'
    );
    expect(copied(lamp).sourceFile).toBeNull();
    expect(copied(lamp).madeAt).toBe('app/Room.tsx:646');
    expect(copied(shade).madeAt).toBe('app/Room.tsx:646');
  });

  it('lists the material of the part that was pointed at first, and says where its object was made', () => {
    const part = (name: string) => node(name, { material: { name, uuid: name } } as unknown as Partial<ThreeObject>);
    const shell = part('shell');
    const lamp = node('lamp', { paMade: 'deskLamp@app/Room.tsx:646', children: [part('shadow'), shell] });
    const picked = pickedFromHit(hitOn(lamp, shell))!;
    const { materials } = lookTargets(picked.object, picked.mesh);
    expect(materials.map((m) => m.label)).toEqual(['shell', 'shadow']);
    expect(lookPayload(picked, materials[0], { roughness: 1 }, { roughness: 0 }).elementSelector).toBe(
      'canvas.room material "shell" in "lamp", inside `deskLamp`'
    );
  });

  it('writes and reads the matrix of an object whose matrix the page sets, and puts it back exactly', () => {
    const calls: number[] = [];
    const vec = { x: 0, y: 0, z: 0, set: () => calls.push(1) };
    const object = node('disk', { matrixAutoUpdate: false, position: vec, matrix: { elements: [...identity] } });
    const picked = { ...pickedFromHit(hitOn(object, object))!, redraw() {} };
    const next: ObjectTransform = { position: [1, 2, 3], rotation: [10, 40, -30], scale: [2, 2, 0.5] };
    const restore = rememberTransform(picked);

    writeTransform(picked, next);
    expect(calls).toEqual([]);
    expect(object.matrixWorldNeedsUpdate).toBe(true);
    expect(readTransform(object)).toEqual(next);

    restore();
    expect(object.matrix.elements).toEqual(identity);
  });

  it('keeps a previewed place on an object the page places every frame, until it is put back', () => {
    const vec = (v: number) => ({
      x: v,
      y: v,
      z: v,
      set(x: number, y: number, z: number) {
        Object.assign(this, { x, y, z });
      },
    });
    const lamp = node('lamp', { position: vec(0), rotation: vec(0), scale: vec(1) });
    const scene = { ...node('room'), isScene: true, children: [lamp] };
    const renderer = { isWebGLRenderer: true, domElement: canvas, render(_scene: unknown, _camera: unknown) {} };
    const host: { __THREE_DEVTOOLS__?: EventTarget } = {};
    watchThreeScenes(host);
    host.__THREE_DEVTOOLS__!.dispatchEvent(new CustomEvent('observe', { detail: renderer }));
    const frame = () => {
      lamp.position.set(0, 0, 0);
      renderer.render.call(renderer, scene, {});
    };
    const picked = { ...pickedFromHit(hitOn(lamp, lamp))!, redraw() {} };
    const still: ObjectTransform = { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
    const moved = { ...still, position: [3, 0, 1] as [number, number, number] };
    const restore = rememberTransform(picked);

    writeTransform(picked, moved);
    expect(objectPayload(picked, still, moved).elementSelector).toBe('canvas.room object "lamp"');
    frame();
    expect(readTransform(lamp).position).toEqual([3, 0, 1]);
    expect(pagePlaces(lamp)).toBe(true);
    expect(objectPayload(picked, still, moved).elementSelector).toBe(
      'canvas.room object "lamp", which the page places in code every frame'
    );

    restore();
    frame();
    expect(readTransform(lamp).position).toEqual([0, 0, 0]);
  });

  it('keeps a previewed light value the page sets every frame, and leaves the page its others', () => {
    const lamp = node('lamp', { type: 'PointLight', intensity: 1, isLight: true, paMade: 'glow@app/Room.tsx:586' } as Partial<ThreeObject>);
    const light = lamp as ThreeObject & { intensity: number };
    const scene = { ...node('room'), isScene: true, children: [lamp] };
    const renderer = { isWebGLRenderer: true, domElement: canvas, render(_scene: unknown, _camera: unknown) {} };
    const host: { __THREE_DEVTOOLS__?: EventTarget } = {};
    watchThreeScenes(host);
    host.__THREE_DEVTOOLS__!.dispatchEvent(new CustomEvent('observe', { detail: renderer }));
    const frame = (x: number) => {
      light.intensity = 1;
      Object.assign(light.position, { x });
      renderer.render.call(renderer, scene, {});
    };
    const base = readLook(light);
    const next = { ...base, intensity: 5 };
    const restore = rememberLook(light, () => {});

    previewLook(light, base, next);
    frame(7);
    expect([light.intensity, light.position.x]).toEqual([5, 7]);
    const picked = pickedFromHit(hitOn(lamp, lamp))!;
    expect(lookPayload(picked, lookTargets(lamp).lights[0], base, next).elementSelector).toBe(
      'canvas.room light "lamp", made as `glow`, which the page sets in code every frame'
    );

    restore();
    frame(7);
    expect(light.intensity).toBe(1);
  });

  it('draws the latest frame again for a page that draws only when its own values change', () => {
    const lamp = node('lamp');
    const room = { ...node('room'), isScene: true, children: [lamp] };
    const overlay = { ...node('overlay'), isScene: true, children: [node('case')] };
    const drawn: string[] = [];
    const own = document.createElement('canvas');
    const renderer = {
      isWebGLRenderer: true,
      domElement: own,
      autoClear: true,
      clearDepth: () => drawn.push('depth'),
      render(scene: ThreeObject, _camera: unknown) {
        drawn.push(`${scene.name}:${this.autoClear}`);
      },
    };
    const host: { __THREE_DEVTOOLS__?: EventTarget } = {};
    watchThreeScenes(host);
    host.__THREE_DEVTOOLS__!.dispatchEvent(new CustomEvent('observe', { detail: renderer }));
    renderer.render.call(renderer, room, {});
    renderer.render.call(renderer, overlay, {});
    drawn.length = 0;
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
    const picked = pickedFromHit({ ...hitOn(lamp, lamp), canvas: own })!;

    picked.redraw();
    picked.redraw();
    frames.splice(0).forEach((run) => run(0));
    expect(drawn).toEqual(['room:true', 'depth', 'overlay:false']);
    expect(renderer.autoClear).toBe(true);

    picked.redraw();
    renderer.render.call(renderer, room, {});
    drawn.length = 0;
    frames.splice(0).forEach((run) => run(0));
    expect(drawn).toEqual([]);
    vi.unstubAllGlobals();
  });

  it('moves with the pointer in the plane that faces the camera, inside a scaled parent too', () => {
    const parent = node('rack', { matrixWorld: { elements: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1] } });
    const object = node('disk', { parent, matrixWorld: { elements: [...identity.slice(0, 14), -5, 1] } });
    const camera = {
      matrixWorldInverse: { elements: identity },
      projectionMatrix: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0] },
    };
    const move = dragPath({ canvas, camera, object })!;
    expect(move(1, 0).map((v) => Number(v.toFixed(4)) + 0)).toEqual([0.025, 0, 0]);
    expect(move(0, 1).map((v) => Number(v.toFixed(4)) + 0)).toEqual([0, -0.05, 0]);

    const { right, down } = dragAxes({ canvas, camera, object })!;
    expect(right.map((v) => Number(v.toFixed(4)))).toEqual([0.025, 0, 0]);
    expect(down.map((v) => Number(v.toFixed(4)) + 0)).toEqual([0, -0.05, 0]);

    const turned = { ...object, matrix: { elements: [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } };
    const alongX = alongAxis({ canvas, camera, object: turned }, 0)!;
    expect(alongX(0, -40).map((v) => Number(v.toFixed(3)) + 0)).toEqual([0, 2, 0]);
    expect(alongX(40, 0).map((v) => Number(v.toFixed(3)) + 0)).toEqual([0, 0, 0]);
    expect(alongAxis({ canvas, camera, object: turned }, 2)).toBeNull();
  });

  it('slides along the desk or the wall the object rests on, no further than its edge', () => {
    const block = (name: string, [x, y, z]: number[], [w, h, d]: number[]) =>
      node(name, {
        matrixWorld: { elements: [...identity.slice(0, 12), x, y, z, 1] },
        geometry: {
          boundingBox: {
            min: { x: -w / 2, y: -h / 2, z: -d / 2, set() {} },
            max: { x: w / 2, y: h / 2, z: d / 2, set() {} },
          },
          computeBoundingBox() {},
        },
      } as unknown as Partial<ThreeObject>);
    const lamp = block('lamp', [0, 0.5, 0], [1, 1, 1]);
    const shelf = block('shelf', [3, 4, -4.5], [2, 1, 1]);
    const ball = block('ball', [0, 5, 0], [1, 1, 1]);
    const room = node('room', {
      matrixWorld: { elements: identity },
      children: [block('desk', [0, -1, 0], [20, 2, 10]), block('wall', [0, 10, -5], [20, 20, 0]), lamp, shelf, ball],
    });
    room.children.forEach((child) => (child.parent = room));
    const tilt = Math.SQRT1_2;
    const camera = {
      matrixWorldInverse: { elements: [1, 0, 0, 0, 0, tilt, tilt, 0, 0, -tilt, tilt, 0, 0, 0, -20, 1] },
      projectionMatrix: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0] },
    };
    const drag = (object: ThreeObject, right: number, down: number) =>
      dragPath({ canvas, camera, object })!(right, down).map((v) => Number(v.toFixed(2)) + 0);

    const [x, y, z] = drag(lamp, 10, 10);
    expect([x > 0, y, z > 0]).toEqual([true, 0, true]);
    const half = canvas.getBoundingClientRect().height / 2;
    const seenAt = (away: number) => (-half * tilt * (0.5 - away)) / (20 - tilt * (0.5 + away));
    expect(seenAt(dragPath({ canvas, camera, object: lamp })!(0, 5)[2]) - seenAt(0)).toBeCloseTo(5, 5);
    expect(drag(lamp, 0, -5000)).toEqual([0, 0, -4.5]);
    expect(drag(lamp, 5000, 0)).toEqual([9.5, 0, 0]);
    const up = drag(shelf, 0, -10);
    expect([up[1] > 0, up[2]]).toEqual([true, 0]);
    Object.assign(shelf.matrixWorld, { elements: [...identity.slice(0, 12), 3, 0.5, -4.5, 1] });
    expect(drag(shelf, 0, -10)[1]).toBeGreaterThan(0);
    expect(drag(ball, 0, 10)[1]).toBeLessThan(0);
  });
});
