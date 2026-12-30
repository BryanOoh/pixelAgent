import { Suspense, useEffect, useMemo, useState } from 'react';
import { Canvas, useLoader, useThree } from '@react-three/fiber';
import {
  type Mesh,
  type MeshStandardMaterial,
  NeutralToneMapping,
  PMREMGenerator,
  SRGBColorSpace,
  TextureLoader,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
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
  scene.traverse((object) => {
    object.castShadow = object.receiveShadow = true;
  });
  return (
    <>
      <primitive object={scene} />
      <mesh name="face" position={[0, 0, 0.039]} receiveShadow>
        <planeGeometry args={[1.64, 1.7]} />
        <meshStandardMaterial map={face} transparent alphaTest={0.5} roughness={0.4} />
      </mesh>
    </>
  );
}

const MONITOR_EXTRAS = ['cord', 'hook', 'outlet', 'plug', 'c9-0', 'c9-1', 'c9-2', 'c9-3', 'c9-4'];

/**
 * The homepage's GT-84 monitor: its case and base as exported for the desk
 * scene, without the cord, wall outlet and string lights that share the file.
 * The homepage shows its DOM screen in the opening; here a glass plane wears
 * a still of the first screen, the PRESS ANY KEY standby face, captured from
 * the homepage's own canvas. The worn plastic is in the roughness and normal
 * maps, so it needs a room to reflect. The file's plastic is the stone one;
 * its colour is scaled down to the charcoal the homepage wears at night, and
 * the picture is tone-mapped as the homepage's room is.
 */
function Monitor() {
  const { scene } = useLoader(GLTFLoader, '/monitor/case.glb');
  const gl = useThree((state) => state.gl);
  const studio = useMemo(() => new PMREMGenerator(gl).fromScene(new RoomEnvironment(), 0.04).texture, [gl]);
  const standby = useLoader(TextureLoader, '/monitor/first-screen.png');
  standby.colorSpace = SRGBColorSpace;
  for (const name of MONITOR_EXTRAS) scene.getObjectByName(name)?.removeFromParent();
  scene.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = true;
    const plastic = mesh.material as MeshStandardMaterial;
    plastic.envMap = studio;
    plastic.envMapIntensity = 0.35;
    if (plastic.map) plastic.color.setScalar(0.3);
  });
  useEffect(() => {
    const before = gl.toneMapping;
    gl.toneMapping = NeutralToneMapping;
    return () => {
      gl.toneMapping = before;
    };
  }, [gl]);
  return (
    <>
      <primitive object={scene} />
      <mesh name="screen" position={[0, 0.435, -0.05]}>
        <planeGeometry args={[5, 4.18]} />
        <meshStandardMaterial color="#000000" emissive="#ffffff" emissiveMap={standby} emissiveIntensity={1} roughness={0.2} />
      </mesh>
    </>
  );
}

export function FloppyScene() {
  const [monitor, setMonitor] = useState(false);
  return (
    <div className="site-scene" data-monitor={monitor}>
      <button type="button" className="site-scene-toggle" aria-pressed={monitor} onClick={() => setMonitor(!monitor)}>
        Monitor
      </button>
      <Canvas shadows camera={{ position: [0, 0, 6.4], fov: 30 }} dpr={[1, 2]}>
        {monitor ? (
          <>
            <ambientLight intensity={0.15} />
            <hemisphereLight name="room" color="#fff4e6" groundColor="#3a2a1c" intensity={0.5} />
            <directionalLight
              name="key"
              position={[-4, 5, 6]}
              intensity={1.6}
              color="#ffe2c4"
              castShadow
              shadow-mapSize={[2048, 2048]}
              shadow-bias={-0.0005}
              shadow-normalBias={0.02}
            />
            <pointLight name="rim" position={[2.4, 1.6, -2.2]} intensity={10} color="#cfe0ff" />
            <Suspense fallback={null}>
              <group name="monitor" position={[0, 0.22, 0]} rotation={[0.04, -0.35, 0]} scale={0.4}>
                <Monitor />
              </group>
              <mesh name="floor" position={[0, -1.43, 0]} rotation={[-1.5708, 0, 0]} receiveShadow>
                <planeGeometry args={[30, 30]} />
                <shadowMaterial opacity={0.45} />
              </mesh>
            </Suspense>
          </>
        ) : (
          <>
            <ambientLight intensity={1.4} />
            <directionalLight
              name="key"
              position={[-4, 5, 6]}
              intensity={2.2}
              castShadow
              shadow-mapSize={[2048, 2048]}
              shadow-bias={-0.0005}
              shadow-normalBias={0.02}
            />
            <pointLight name="rim" position={[2.4, 1.6, -2.2]} intensity={14} color="#cfe0ff" />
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
              <mesh name="floor" position={[0, -0.92, 0]} rotation={[-1.5708, 0, 0]} receiveShadow>
                <planeGeometry args={[30, 30]} />
                <shadowMaterial opacity={0.3} />
              </mesh>
            </Suspense>
          </>
        )}
      </Canvas>
    </div>
  );
}
