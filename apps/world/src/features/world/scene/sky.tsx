"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";

/** A gradient dome: Mars' horizon colour rising into its zenith colour. Follows nothing; it's huge. */
export function SkyDome({ horizon, zenith }: { horizon: string; zenith: string }) {
  const uniforms = useMemo(
    () => ({ horizon: { value: new THREE.Color() }, zenith: { value: new THREE.Color() } }),
    [],
  );
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms,
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 horizon;
          uniform vec3 zenith;
          varying vec3 vDir;
          void main() {
            float h = clamp(vDir.y, 0.0, 1.0);
            gl_FragColor = vec4(mix(horizon, zenith, pow(h, 0.55)), 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [uniforms],
  );
  useEffect(() => {
    uniforms.horizon.value.set(horizon);
    uniforms.zenith.value.set(zenith);
  }, [uniforms, horizon, zenith]);
  return (
    <mesh material={material} renderOrder={-1}>
      <sphereGeometry args={[800, 32, 16]} />
    </mesh>
  );
}
