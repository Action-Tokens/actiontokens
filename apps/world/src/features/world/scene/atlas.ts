import * as THREE from "three";

import { OWNER_COLOURS, type Plot } from "../layout";
import { shade } from "./toon";

/** The colour of a plot's ground: its owner's, the visitor's own green, or free-plot lime. */
export function groundColour(plot: Plot, ownerColours: boolean, me: string | null) {
  if (me && plot.owner === me) return "#4dff2a";
  if (plot.state === "unclaimed") return "#bef264";
  if (plot.state === "owned" && ownerColours) return OWNER_COLOURS[plot.hue]!;
  return "#f3ead9";
}

/**
 * Every plot's floor picture in one texture, so all the tiles draw in a single call. Each plot
 * gets a square cell: a bright cartoon tile in its colour, with its grid reference and code (an
 * owner's pictures go on a billboard beside the plot instead).
 */
export type FloorAtlas = {
  texture: THREE.CanvasTexture;
  /** Per plot, the bottom-left of its cell in UV space. */
  offsets: Float32Array;
  /** One cell's size in UV space. */
  scale: number;
  dispose: () => void;
};

const MAX = 4096;

export function buildAtlas(
  plots: Plot[],
  ownerColours: boolean,
  me: string | null,
  /** Plots merged into a block: painted without a border, so the block reads as one piece. */
  merged = new Set<number>(),
): FloorAtlas {
  const cols = Math.max(1, Math.ceil(Math.sqrt(plots.length)));
  // 128 px a plot reads clearly at walking distance and keeps the texture small on the GPU
  // (556 plots: 3072 px square, a third of the memory of 160 px cells).
  const cell = Math.max(64, Math.min(128, Math.floor(MAX / cols)));
  const size = cols * cell;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const offsets = new Float32Array(plots.length * 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  // A little inset, so mipmaps don't bleed a neighbour's cell into the edge.
  const inset = 2 / size;

  plots.forEach((plot, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    offsets[i * 2] = (col * cell) / size + inset;
    offsets[i * 2 + 1] = 1 - ((row + 1) * cell) / size + inset;
    paintCell(ctx, plot, col * cell, row * cell, cell, ownerColours, me, merged.has(plot.number));
  });

  return {
    texture,
    offsets,
    scale: cell / size - inset * 2,
    dispose: () => texture.dispose(),
  };
}

function paintCell(
  ctx: CanvasRenderingContext2D,
  plot: Plot,
  x: number,
  y: number,
  size: number,
  ownerColours: boolean,
  me: string | null,
  merged: boolean,
) {
  const colour = groundColour(plot, ownerColours, me);
  ctx.save();
  ctx.translate(x, y);
  // Flat bright colour and a lighter corner (the cartoon "shine"); a plot merged into a block is
  // plain colour, so the block's ground runs on unbroken.
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, size, size);
  if (!merged) {
    ctx.fillStyle = shade(colour, 0.25);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(size * 0.55, 0);
    ctx.lineTo(0, size * 0.55);
    ctx.closePath();
    ctx.fill();
  }

  const ink = "#1a1110";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  // The grid reference, big, with a white edge like a sticker.
  // The map position ("3, -5"), as big as fits.
  let px = Math.round(size * 0.3);
  ctx.font = `900 ${px}px system-ui, sans-serif`;
  while (ctx.measureText(plot.ref).width > size * 0.84 && px > 10)
    ctx.font = `900 ${--px}px system-ui, sans-serif`;
  ctx.lineWidth = size * 0.04;
  ctx.strokeStyle = "rgba(255,255,255,0.75)";
  ctx.strokeText(plot.ref, size / 2, size * 0.44);
  ctx.fillStyle = ink;
  ctx.fillText(plot.ref, size / 2, size * 0.44);
  ctx.font = `700 ${Math.round(size * 0.085)}px ui-monospace, Menlo, monospace`;
  ctx.globalAlpha = 0.75;
  ctx.fillText(plot.code, size / 2, size * 0.66);
  ctx.globalAlpha = 1;
  if (plot.state === "unclaimed") {
    const label = "FREE";
    ctx.font = `900 ${Math.round(size * 0.08)}px system-ui, sans-serif`;
    const w = ctx.measureText(label).width + size * 0.08;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.roundRect(size / 2 - w / 2, size * 0.74, w, size * 0.11, size * 0.055);
    ctx.fill();
    ctx.fillStyle = "#bef264";
    ctx.fillText(label, size / 2, size * 0.797);
  }
  ctx.restore();
}
