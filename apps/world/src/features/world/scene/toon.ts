import * as THREE from "three";

/**
 * The world's cartoon look: cel shading in three flat bands of light (lit, half, shade) instead of
 * smooth gradients, and dark outlines round the chunky shapes.
 */

let gradient: THREE.DataTexture | null = null;

/** The light bands toon materials step through. */
export function toonGradient() {
  if (!gradient) {
    gradient = new THREE.DataTexture(new Uint8Array([150, 215, 255]), 3, 1, THREE.RedFormat);
    gradient.minFilter = THREE.NearestFilter;
    gradient.magFilter = THREE.NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

/** The outline colour, and how far it stands out from a shape (metres). */
export const OUTLINE = "#1a1110";
export const OUTLINE_W = 0.09;

/** A colour made lighter (amount > 0) or darker. */
export function shade(hex: string, amount: number) {
  const c = new THREE.Color(hex);
  return `#${(amount < 0 ? c.multiplyScalar(1 + amount) : c.lerp(new THREE.Color("#fff"), amount)).getHexString()}`;
}

/** Paints a cartoon tile top onto a canvas: a bold rounded border inside the edge. */
export function tileBorder(ctx: CanvasRenderingContext2D, size: number, colour: string) {
  const w = size * 0.035;
  ctx.strokeStyle = colour;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.roundRect(w * 1.2, w * 1.2, size - w * 2.4, size - w * 2.4, size * 0.08);
  ctx.stroke();
}
