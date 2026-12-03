"use client";

import { Line } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type * as THREE from "three";

import { live, useWorld } from "../store";

/** The way the player is walking on their own: a dashed line on the ground and a ring at its end. */
export function RouteLine() {
  const route = useWorld((s) => s.route);
  const ring = useRef<THREE.Mesh>(null);
  const line = useRef<{ material: { dashOffset: number } }>(null);

  useFrame(({ clock }, dt) => {
    if (ring.current) ring.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 4) * 0.12);
    // The dashes run towards the destination.
    if (line.current) line.current.material.dashOffset -= dt * 2;
  });

  if (!route) return null;
  const end = route[route.length - 1]!;
  const points = [live.player, ...route].map((p) => [p.x, 0.5, p.z] as [number, number, number]);
  return (
    <group>
      {points.length > 1 && (
        <Line
          ref={line as never}
          points={points}
          color="#4dff2a"
          lineWidth={4}
          dashed
          dashSize={0.8}
          gapSize={0.5}
          transparent
          opacity={0.9}
          depthTest={false}
          renderOrder={5}
        />
      )}
      <mesh ref={ring} position={[end.x, 0.55, end.z]} rotation-x={-Math.PI / 2} renderOrder={5}>
        <ringGeometry args={[0.7, 0.95, 40]} />
        <meshBasicMaterial
          color="#4dff2a"
          transparent
          opacity={0.9}
          depthTest={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}
