import { useEffect, useRef } from 'react';
import {
  AmbientLight,
  DirectionalLight,
  Group,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

type Triple = [number, number, number];

function lit(name: string): Scene {
  const scene = new Scene();
  scene.name = name;
  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.position.set(-4, 5, 6);
  scene.add(new AmbientLight(0xffffff, 1.4), sun);
  return scene;
}

function addDisk(
  scene: Scene,
  name: string,
  position: Triple,
  rotation: Triple,
  onLoad: () => void,
  fixed = false
): Group {
  const disk = new Group();
  disk.name = name;
  disk.position.set(...position);
  disk.rotation.set(...rotation);
  if (fixed) {
    disk.matrixAutoUpdate = false;
    disk.updateMatrix();
  }
  scene.add(disk);
  new GLTFLoader().load(`/floppy/disk-${name}.glb`, (gltf) => {
    disk.add(gltf.scene);
    onLoad();
  });
  return disk;
}

/**
 * A room scene laid out the way a hand-written three.js page does it: no
 * react-three-fiber, the canvas takes no pointer events and sits under a DOM
 * layer, one canvas is drawn in two passes, each scene with its own camera, one
 * model has a matrix the page wrote itself, one is placed again every frame, and
 * a frame is drawn only when the page's own values have changed.
 */
export function PlainScene() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current!;
    const renderer = new WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.prepend(renderer.domElement);

    const shelf = lit('shelf');
    const shelfCamera = new PerspectiveCamera(30, 1, 0.1, 100);
    shelfCamera.position.set(0, 0, 6.4);
    let loaded = 0;
    const onLoad = () => loaded++;
    const play = addDisk(shelf, 'play', [-2.05, 0.05, 0], [0.1, 0.45, -0.08], onLoad);
    addDisk(shelf, 'vinyl', [0, -0.05, 0.2], [-0.08, -0.2, 0.05], onLoad, true);

    const front = lit('front');
    const frontCamera = new PerspectiveCamera(20, 1, 0.1, 100);
    frontCamera.position.set(-1.2, 0.6, 9);
    frontCamera.lookAt(0, 0, 0);
    const cloud = addDisk(front, 'cloud', [1.1, 0.1, 0], [0.06, -0.5, 0.1], onLoad);

    const fit = () => {
      renderer.setSize(el.clientWidth, el.clientHeight, false);
      for (const camera of [shelfCamera, frontCamera]) {
        camera.aspect = el.clientWidth / el.clientHeight;
        camera.updateProjectionMatrix();
      }
    };
    const resize = new ResizeObserver(fit);
    resize.observe(el);

    let drawn = '';
    let frame = requestAnimationFrame(function draw() {
      frame = requestAnimationFrame(draw);
      cloud.position.set(1.1, 0.1, 0);
      const now = [el.clientWidth, el.clientHeight, loaded, ...play.position.toArray(), ...cloud.position.toArray()].join();
      if (now === drawn) return;
      drawn = now;
      renderer.render(shelf, shelfCamera);
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(front, frontCamera);
      renderer.autoClear = true;
    });

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return (
    <div ref={host} className="site-scene site-scene--plain">
      <div className="site-scene-cover">
        <span>shelf pass, then front pass</span>
        <button type="button" className="site-scene-hotspot" aria-label="the cloud disk" />
      </div>
    </div>
  );
}
