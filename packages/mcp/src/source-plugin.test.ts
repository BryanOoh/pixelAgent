import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  pixelagentSourcePlugin,
  PIXELAGENT_SOURCE_ATTR,
  THREE_SOURCE_PROP,
} from './source-plugin.js';

interface InlineTransformResult {
  code: string;
  map: unknown;
}

function runTransform(
  pluginInput: ReturnType<typeof pixelagentSourcePlugin>,
  code: string,
  id: string
): InlineTransformResult | null {
  // Vite plugin `transform` may be an object with `handler`; here we wrote a plain function.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const transform = pluginInput.transform as any;
  const fn = typeof transform === 'function' ? transform : transform?.handler;
  if (!fn) throw new Error('source plugin has no transform fn');
  // Vite passes `this` as the plugin context — our plugin never uses it.
  return fn.call({}, code, id);
}

describe('pixelagentSourcePlugin', () => {
  const projectRoot = '/project';

  it('adds data-pa-src to JSX opening elements in .tsx', () => {
    const plugin = pixelagentSourcePlugin({ projectRoot });
    const result = runTransform(
      plugin,
      `export function Hero() {
  return <h1>Hello</h1>;
}`,
      '/project/src/Hero.tsx'
    );
    expect(result).not.toBeNull();
    expect(result!.code).toContain(`${PIXELAGENT_SOURCE_ATTR}="src/Hero.tsx:2"`);
  });

  it('annotates nested and self-closing elements', () => {
    const plugin = pixelagentSourcePlugin({ projectRoot });
    const result = runTransform(
      plugin,
      `export const A = () => (
  <div>
    <span><img src="x" /></span>
  </div>
);`,
      '/project/src/A.tsx'
    );
    expect(result).not.toBeNull();
    const code = result!.code;
    expect(code).toContain(`${PIXELAGENT_SOURCE_ATTR}="src/A.tsx:2"`); // div
    expect(code).toContain(`${PIXELAGENT_SOURCE_ATTR}="src/A.tsx:3"`); // span
    expect(code).toContain(`${PIXELAGENT_SOURCE_ATTR}="src/A.tsx:3"`); // img on same line
  });

  it('does not overwrite existing data-pa-src', () => {
    const plugin = pixelagentSourcePlugin({ projectRoot });
    const result = runTransform(
      plugin,
      `export const A = () => <div data-pa-src="manual.tsx:99">x</div>;`,
      '/project/src/A.tsx'
    );
    // No new attribute should be injected → transform returns null (no mutation).
    expect(result).toBeNull();
  });

  it('stamps three.js objects with a plain prop and leaves drei components alone', () => {
    const plugin = pixelagentSourcePlugin({ projectRoot });
    const result = runTransform(
      plugin,
      `import { Canvas } from '@react-three/fiber';
import { Box } from '@react-three/drei';
export const Scene = () => (
  <Canvas>
    <mesh>
      <meshStandardMaterial color="red" />
    </mesh>
    <Box />
  </Canvas>
);`,
      '/project/src/Scene.tsx'
    );
    const lines = result!.code.split('\n');
    const stamped = lines.filter((line) => line.includes(PIXELAGENT_SOURCE_ATTR));
    expect(stamped).toHaveLength(1);
    expect(stamped[0]).toContain('<Canvas');
    expect(lines.filter((line) => line.includes(THREE_SOURCE_PROP)).map((line) => line.trim())).toEqual([
      '<mesh paSrc="mesh@src/Scene.tsx:5">',
      '<meshStandardMaterial color="red" paSrc="meshStandardMaterial@src/Scene.tsx:6" />',
    ]);
  });

  it('leaves a keyed Fragment alone, which takes no props but key and children', () => {
    const plugin = pixelagentSourcePlugin({ projectRoot });
    const result = runTransform(
      plugin,
      `import React, { Fragment } from 'react';
export const Rows = () => (
  <ul>
    <Fragment key="a"><li>a</li></Fragment>
    <React.Fragment key="b"><li>b</li></React.Fragment>
  </ul>
);`,
      '/project/src/Rows.tsx'
    );
    const fragments = result!.code.split('\n').filter((line) => line.includes('Fragment key'));
    expect(fragments).toHaveLength(2);
    expect(fragments.some((line) => line.includes(`Fragment key="a" ${PIXELAGENT_SOURCE_ATTR}`))).toBe(false);
    expect(fragments.some((line) => line.includes(`Fragment key="b" ${PIXELAGENT_SOURCE_ATTR}`))).toBe(false);
  });

  it('skips non-JSX files', () => {
    const plugin = pixelagentSourcePlugin({ projectRoot });
    const result = runTransform(
      plugin,
      `export const x = 1;`,
      '/project/src/util.ts'
    );
    expect(result).toBeNull();
  });

  it('skips node_modules', () => {
    const plugin = pixelagentSourcePlugin({ projectRoot });
    const result = runTransform(
      plugin,
      `export const A = () => <div>x</div>;`,
      '/project/node_modules/foo/dist/index.tsx'
    );
    expect(result).toBeNull();
  });

  it('handles JSX fragments without crashing', () => {
    const plugin = pixelagentSourcePlugin({ projectRoot });
    const result = runTransform(
      plugin,
      `export const A = () => (
  <>
    <span>x</span>
  </>
);`,
      '/project/src/A.tsx'
    );
    // Fragments themselves have no JSXOpeningElement, but the <span> inside should be tagged.
    expect(result).not.toBeNull();
    expect(result!.code).toContain(`${PIXELAGENT_SOURCE_ATTR}="src/A.tsx:3"`);
  });

  it('stays serve-only unless build is requested', () => {
    expect(pixelagentSourcePlugin({ projectRoot }).apply).toBe('serve');
    expect(pixelagentSourcePlugin({ projectRoot, build: true }).apply).toBeUndefined();
  });

  it('emits the commit meta tag only when a commit is given', () => {
    expect(pixelagentSourcePlugin({ projectRoot }).transformIndexHtml).toBeUndefined();
    const hook = pixelagentSourcePlugin({ projectRoot, commit: 'a1b2c3d' }).transformIndexHtml;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const run = typeof hook === 'function' ? hook : (hook as any).handler;
    expect(run('<html></html>', {})).toEqual([
      { tag: 'meta', attrs: { name: 'pixelagent-commit', content: 'a1b2c3d' }, injectTo: 'head' },
    ]);
  });
});

describe('plain three.js objects', () => {
  it('stamps what `new` makes from three with its variable and line, and nothing else', () => {
    const { code } = runTransform(
      pixelagentSourcePlugin({ projectRoot: '/project' }),
      `import * as THREE from 'three';
import { Group as G } from 'three';
import { Mesh } from './other';
const wall = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial()
);
let shelf; shelf = new G();
const v = new THREE.Vector3(); const m = new Mesh();`,
      '/project/src/Room.tsx'
    )!;
    expect(code.match(/paMade: "[^"]*"/g)).toEqual([
      'paMade: "MeshBasicMaterial@src/Room.tsx:6"',
      'paMade: "wall@src/Room.tsx:4"',
      'paMade: "shelf@src/Room.tsx:8"',
    ]);
  });
});

describe('Next.js loader', () => {
  it('leaves the file as it is outside next dev', () => {
    const loader = createRequire(import.meta.url)('../next-loader.cjs');
    const code = 'export const A = () => <div />;';
    expect(loader.call({ resourcePath: '/project/app/A.tsx' }, code)).toBe(code);
  });
});
