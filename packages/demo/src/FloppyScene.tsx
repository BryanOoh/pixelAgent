import { Suspense } from 'react';
import { Canvas, useLoader } from '@react-three/fiber';
import { SRGBColorSpace, TextureLoader } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * One 3.5in disk: the shell exported from the Blender model behind the
 * homepage's floppies, with that disk's baked face, label and wear included,
 * laid over its front.
 */
function Disk({ name }: { name: string }) {
  const { scene } = useLoader(GLTFLoader, `/floppy/disk-${name}.glb`);
  const face = useLoader(TextureLoader, `/floppy/disk-${name}.webp`);
  face.colorSpace = SRGBColorSpace;
  return (
    <>
      <primitive object={scene} />
      <mesh name="face" position={[0, 0, 0.039]}>
        <planeGeometry args={[1.64, 1.7]} />
        <meshBasicMaterial map={face} transparent alphaTest={0.5} toneMapped={false} />
      </mesh>
    </>
  );
}

export function FloppyScene() {
  return (
    <div className="site-scene">
      <Canvas camera={{ position: [0, 0, 6.4], fov: 30 }} dpr={[1, 2]}>
        <ambientLight intensity={1.4} />
        <directionalLight position={[-4, 5, 6]} intensity={2.2} />
        <Suspense fallback={null}>
          <group name="play" position={[-2.05, 0.05, 0]} rotation={[0.1, 0.45, -0.08]} scale={1}>
            <Disk name="play" />
          </group>
          <group name="vinyl" position={[0, -0.05, 0.2]} rotation={[-0.08, -0.2, 0.05]} scale={1}>
            <Disk name="vinyl" />
          </group>
          <group name="cloud" position={[2.05, 0.05, 0]} rotation={[0.06, -0.5, 0.1]} scale={1}>
            <Disk name="cloud" />
          </group>
        </Suspense>
      </Canvas>
    </div>
  );
}
