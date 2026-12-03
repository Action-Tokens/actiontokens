import * as THREE from "three";

import { CELL_B, ROOF_H } from "../build";
import { toonGradient } from "./toon";

/**
 * What built pieces are made of: textures painted in the browser (planks, bricks, metal panels,
 * roof shingles, a crate), cel-shaded materials, and shared shapes. Made once and reused by every
 * piece, so a big build costs little.
 */

const SIZE = 256;

function paint(draw: (ctx: CanvasRenderingContext2D) => void, repeat = 1) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  draw(canvas.getContext("2d")!);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  return t;
}

/** A little stable noise for grain and speckle. */
const rand = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

const planks = (base: string, dark: string) =>
  paint((ctx) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, SIZE, SIZE);
    const boards = 6;
    const w = SIZE / boards;
    for (let b = 0; b < boards; b++) {
      ctx.fillStyle = `rgba(0,0,0,${0.04 + rand(b) * 0.1})`;
      ctx.fillRect(b * w, 0, w, SIZE);
      // Grain.
      ctx.strokeStyle = "rgba(60,30,10,0.18)";
      ctx.lineWidth = 1;
      for (let g = 0; g < 5; g++) {
        const x = b * w + rand(b * 9 + g) * w;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + 4, SIZE * 0.3, x - 4, SIZE * 0.7, x + 2, SIZE);
        ctx.stroke();
      }
      // A knot, and the seam between boards.
      ctx.fillStyle = "rgba(70,35,12,0.35)";
      ctx.beginPath();
      ctx.ellipse(b * w + w / 2, rand(b + 3) * SIZE, 3, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = dark;
      ctx.fillRect(b * w, 0, 2, SIZE);
    }
  });

const bricks = paint((ctx) => {
  ctx.fillStyle = "#e7d8c4"; // mortar
  ctx.fillRect(0, 0, SIZE, SIZE);
  const rows = 8;
  const h = SIZE / rows;
  const w = SIZE / 4;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 ? w / 2 : 0;
    for (let c = -1; c < 5; c++) {
      const tone = 0.85 + rand(r * 13 + c) * 0.3;
      ctx.fillStyle = `rgb(${Math.round(190 * tone)},${Math.round(82 * tone)},${Math.round(58 * tone)})`;
      ctx.fillRect(c * w + offset + 3, r * h + 3, w - 6, h - 6);
    }
  }
});

const metal = paint((ctx) => {
  ctx.fillStyle = "#9fb3c4";
  ctx.fillRect(0, 0, SIZE, SIZE);
  // Corrugation.
  for (let x = 0; x < SIZE; x += 16) {
    const g = ctx.createLinearGradient(x, 0, x + 16, 0);
    g.addColorStop(0, "rgba(255,255,255,0.22)");
    g.addColorStop(0.5, "rgba(0,0,0,0.12)");
    g.addColorStop(1, "rgba(255,255,255,0.22)");
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 16, SIZE);
  }
  // Panel seams and rivets.
  ctx.fillStyle = "rgba(30,40,50,0.45)";
  ctx.fillRect(0, SIZE / 2 - 2, SIZE, 4);
  ctx.fillRect(0, 0, SIZE, 3);
  for (let x = 12; x < SIZE; x += 32)
    for (const y of [10, SIZE / 2 - 10, SIZE / 2 + 10, SIZE - 10]) {
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
});

const shingles = (colour: string) =>
  paint((ctx) => {
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, SIZE, SIZE);
    const rows = 8;
    const h = SIZE / rows;
    for (let r = 0; r < rows; r++) {
      const offset = r % 2 ? 16 : 0;
      for (let c = -1; c < 9; c++) {
        ctx.fillStyle = `rgba(0,0,0,${0.08 + rand(r * 7 + c) * 0.14})`;
        ctx.beginPath();
        ctx.roundRect(c * 32 + offset + 1, r * h + 1, 30, h - 2, [0, 0, 8, 8]);
        ctx.fill();
      }
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(0, r * h + h - 3, SIZE, 3);
    }
  });

const crate = paint((ctx) => {
  ctx.fillStyle = "#b9824a";
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.strokeStyle = "rgba(70,35,12,0.4)";
  for (let y = 0; y < SIZE; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(SIZE, y);
    ctx.stroke();
  }
  // The frame and the cross brace.
  ctx.strokeStyle = "#7a4b25";
  ctx.lineWidth = 26;
  ctx.strokeRect(13, 13, SIZE - 26, SIZE - 26);
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(26, 26);
  ctx.lineTo(SIZE - 26, SIZE - 26);
  ctx.stroke();
});

let cache: ReturnType<typeof make> | null = null;

function make() {
  const toon = toonGradient();
  const textured = (map: THREE.Texture, colour = "#ffffff") =>
    new THREE.MeshToonMaterial({ map, color: colour, gradientMap: toon });
  const flat = (colour: string) => new THREE.MeshToonMaterial({ color: colour, gradientMap: toon });
  const wood = planks("#c98b4f", "rgba(80,40,15,0.6)");

  // A gable roof's cross-section (a triangle with eaves), run the length of the cell.
  const eave = 0.3;
  const half = CELL_B / 2 + eave;
  const profile = new THREE.Shape([
    new THREE.Vector2(-half, 0),
    new THREE.Vector2(half, 0),
    new THREE.Vector2(0, ROOF_H),
  ]);
  const roof = new THREE.ExtrudeGeometry(profile, {
    depth: CELL_B + eave * 2,
    bevelEnabled: false,
  });
  roof.translate(0, 0, -(CELL_B + eave * 2) / 2);

  return {
    /** Walls, doors, windows, floors and stairs, by material: wood, brick, metal. */
    structure: [textured(wood), textured(bricks), textured(metal)],
    /** Roof shingles, by material. */
    roof: [
      textured(shingles("#8a5a34")),
      textured(shingles("#9c3b2a")),
      textured(shingles("#5d6b78")),
    ],
    crate: textured(crate),
    trim: flat("#3a2a22"),
    trunk: flat("#7a4a2a"),
    leaves: [flat("#4caf50"), flat("#3e9a45"), flat("#5cc25f")],
    post: flat("#2b2422"),
    pot: flat("#c8553d"),
    bush: flat("#66bb4a"),
    flower: flat("#ffd54a"),
    bulb: new THREE.MeshBasicMaterial({ color: "#ffe2a0", toneMapped: false }),
    glass: new THREE.MeshBasicMaterial({
      color: "#a9dcff",
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }),
    shapes: {
      box: new THREE.BoxGeometry(1, 1, 1),
      roof,
      trunk: new THREE.CylinderGeometry(0.14, 0.22, 1.9, 7),
      blob: new THREE.IcosahedronGeometry(1, 0),
      post: new THREE.CylinderGeometry(0.06, 0.08, 3, 8),
      arm: new THREE.BoxGeometry(0.7, 0.06, 0.06),
      head: new THREE.CylinderGeometry(0.12, 0.26, 0.22, 10),
      bulb: new THREE.SphereGeometry(0.12, 10, 8),
      pot: new THREE.CylinderGeometry(0.32, 0.24, 0.5, 10),
      bush: new THREE.IcosahedronGeometry(0.42, 1),
      flower: new THREE.SphereGeometry(0.08, 6, 5),
    },
  };
}

/** The shared materials and shapes (made on first use, in the browser). */
export function buildKit() {
  cache ??= make();
  return cache;
}
