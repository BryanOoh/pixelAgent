'use client';

import { Canvas } from '@react-three/fiber';

export function Scene() {
  return (
    <section>
      <p style={{ color: 'rgb(0, 0, 0)' }}>Client paragraph</p>
      <div style={{ width: '320px', height: '240px' }}>
        <Canvas>
          <ambientLight intensity={1} />
          <mesh name="box" position={[0, 0, 0]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial color="orange" />
          </mesh>
        </Canvas>
      </div>
    </section>
  );
}
