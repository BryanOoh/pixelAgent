/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import {
  boxOutline,
  objectBox,
  objectPayload,
  pickThreeObject,
  propLiteral,
  watchThreeScenes,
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
