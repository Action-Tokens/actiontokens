import {
  type Bounds,
  HALF,
  type Land,
  linkRect,
  OWNER_COLOURS,
  PAVE,
  PAVE_R,
  type Plot,
  toWorld,
} from "../layout";
import type { Region } from "../regions";

/**
 * Drawing the settlement from above, shared by the minimap and the full map so they always agree.
 * North (−z) is up; the canvas's y is the world's z.
 */

/** What part of the world a canvas shows: `scale` pixels per metre, centred on (fx, fz). */
export type MapView = { width: number; height: number; fx: number; fz: number; scale: number };

export const toScreen = (v: MapView, x: number, z: number) => ({
  x: v.width / 2 + (x - v.fx) * v.scale,
  y: v.height / 2 + (z - v.fz) * v.scale,
});

export const toMap = (v: MapView, sx: number, sy: number) => ({
  x: v.fx + (sx - v.width / 2) / v.scale,
  z: v.fz + (sy - v.height / 2) / v.scale,
});

/** The map's colours, also used by its legend. */
export const MAP = {
  sand: "#3b2219",
  road: "#211d1c",
  pavement: "#5a4d47",
  free: "#bef264",
  freeEdge: "#1a1110",
  mine: "#4dff2a",
  other: "rgba(255,255,255,0.14)",
};

export function plotColour(plot: Plot, me: string | null, onlyMine: boolean) {
  if (onlyMine && me) return plot.owner === me ? MAP.mine : MAP.other;
  if (me && plot.owner === me) return MAP.mine;
  if (plot.state === "owned") return OWNER_COLOURS[plot.hue]!;
  if (plot.state === "unclaimed") return MAP.free;
  return MAP.other;
}

/** A rectangle in world metres, as a path on the canvas. */
function rectPath(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
) {
  const a = toScreen(v, x0, z0);
  const b = toScreen(v, x1, z1);
  ctx.beginPath();
  ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
}

export type MapLayer = {
  land: Land<Plot>;
  bounds: Bounds;
  me: string | null;
  onlyMine: boolean;
  selected: number | null;
  hovered?: number | null;
  /** City and district names, drawn when there's room for them. */
  regions?: Region[];
  /** Column and row numbers along the edges (the full map). */
  grid?: boolean;
};

export function drawMap(ctx: CanvasRenderingContext2D, v: MapView, layer: MapLayer) {
  const { land, me, onlyMine, selected, hovered, regions, grid } = layer;
  const plots = land.plots;
  ctx.fillStyle = MAP.sand;
  ctx.fillRect(0, 0, v.width, v.height);

  const margin = PAVE_R * v.scale + 4;
  const visible = (x: number, z: number) => {
    const p = toScreen(v, x, z);
    return !(p.x < -margin || p.y < -margin || p.x > v.width + margin || p.y > v.height + margin);
  };
  const detailed = v.scale > 1.1;

  // Pavements, then the ground merging blocks, then each plot.
  if (detailed) {
    ctx.fillStyle = MAP.pavement;
    for (const p of plots) {
      const c = toWorld(p.gridX, p.gridY);
      if (!visible(c.x, c.z)) continue;
      rectPath(ctx, v, c.x - PAVE_R, c.z - PAVE_R, c.x + PAVE_R, c.z + PAVE_R);
      ctx.fill();
    }
    for (const link of land.links) {
      const r = linkRect(link, HALF - PAVE, PAVE_R);
      rectPath(ctx, v, r.minX, r.minZ, r.maxX, r.maxZ);
      ctx.fill();
    }
  }
  for (const link of land.links) {
    const r = linkRect(link, HALF);
    rectPath(ctx, v, r.minX, r.minZ, r.maxX, r.maxZ);
    ctx.fillStyle = plotColour(plots[link.plots[0]!]!, me, onlyMine);
    ctx.fill();
  }
  const half = Math.max(0.8 / v.scale, HALF);
  for (const plot of plots) {
    const c = toWorld(plot.gridX, plot.gridY);
    if (!visible(c.x, c.z)) continue;
    rectPath(ctx, v, c.x - half, c.z - half, c.x + half, c.z + half);
    ctx.fillStyle = plotColour(plot, me, onlyMine);
    ctx.fill();
    if (detailed && plot.state === "unclaimed" && !onlyMine) {
      ctx.strokeStyle = "rgba(26,17,16,0.55)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (plot.number === hovered || plot.number === selected) {
      const ring = HALF + 2 / v.scale;
      rectPath(ctx, v, c.x - ring, c.z - ring, c.x + ring, c.z + ring);
      ctx.strokeStyle = plot.number === selected ? "#ffffff" : "rgba(255,255,255,0.6)";
      ctx.lineWidth = plot.number === selected ? 2.5 : 1.5;
      ctx.stroke();
    }
    // Grid references on the plots once there's room to read them.
    if (grid && HALF * 2 * v.scale > 34) {
      const p = toScreen(v, c.x, c.z);
      ctx.font = `800 ${Math.min(16, Math.round(HALF * v.scale * 0.55))}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(26,17,16,0.85)";
      ctx.fillText(plot.ref, p.x, p.y);
    }
  }

  // Place names: districts when zoomed out, cities when closer.
  if (regions) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const region of regions) {
      // Districts when the whole county is in view, cities once zoomed in: never both at once.
      const show =
        (region.level === "district" && v.scale < 1.6) ||
        (region.level === "city" && v.scale >= 1.6 && v.scale < 7);
      if (!show) continue;
      const p = toScreen(v, region.x, region.z);
      const district = region.level === "district";
      ctx.font = district ? "800 15px system-ui, sans-serif" : "700 12px system-ui, sans-serif";
      ctx.letterSpacing = district ? "3px" : "1px";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(0,0,0,0.75)";
      ctx.strokeText(region.name.toUpperCase(), p.x, p.y);
      ctx.fillStyle = district ? "rgba(255,217,184,0.95)" : "#ffffff";
      ctx.fillText(region.name.toUpperCase(), p.x, p.y);
    }
    ctx.letterSpacing = "0px";
  }

  if (grid) drawGridEdges(ctx, v, plots);
}

/**
 * The map's edges: each column's number along the top and each row's down the left, over the
 * plots they name (a plot's map position is its column and row). Every few are skipped when
 * they'd crowd.
 */
function drawGridEdges(ctx: CanvasRenderingContext2D, v: MapView, plots: Plot[]) {
  const columns = new Set(plots.map((p) => p.gridX));
  const rows = new Set(plots.map((p) => p.gridY));
  const BAR = 22;
  ctx.fillStyle = "rgba(10,8,8,0.78)";
  ctx.fillRect(0, 0, v.width, BAR);
  ctx.fillRect(0, 0, BAR + 8, v.height);
  ctx.font = "800 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff3c4";
  const stepPx = (HALF * 2 + 7.2) * v.scale;
  const n = Math.max(1, Math.ceil(26 / stepPx));
  for (const gx of columns) {
    if (gx % n) continue;
    const x = toScreen(v, toWorld(gx, 0).x, 0).x;
    if (x > BAR + 14 && x < v.width - 8) ctx.fillText(String(gx), x, BAR / 2 + 1);
  }
  for (const gy of rows) {
    if (gy % n) continue;
    const y = toScreen(v, 0, toWorld(0, gy).z).y;
    if (y > BAR + 8 && y < v.height - 8) ctx.fillText(String(gy), (BAR + 8) / 2, y);
  }
}

/** The player: where the camera looks (a soft cone) and the way they face (an arrow). */
export function drawPlayer(
  ctx: CanvasRenderingContext2D,
  v: MapView,
  player: { x: number; z: number; heading: number },
  yaw: number,
  size = 1,
) {
  const p = toScreen(v, player.x, player.z);
  ctx.save();
  ctx.translate(p.x, p.y);
  // The camera sits behind the player at `yaw` and looks the other way; an upward shape turned
  // by (π − direction) points along a heading (0 = +z, south, down the map).
  ctx.save();
  ctx.rotate(-yaw);
  const cone = ctx.createRadialGradient(0, 0, 0, 0, 0, 40 * size);
  cone.addColorStop(0, "rgba(77,255,42,0.35)");
  cone.addColorStop(1, "rgba(77,255,42,0)");
  ctx.fillStyle = cone;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 40 * size, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.rotate(Math.PI - player.heading);
  ctx.scale(size, size);
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(6, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-6, 6);
  ctx.closePath();
  ctx.fillStyle = "#4dff2a";
  ctx.shadowColor = "rgba(0,0,0,0.7)";
  ctx.shadowBlur = 6;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#08140a";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

/** Sizes a canvas to its CSS box at the screen's pixel density; returns the 2D context. */
export function fitCanvas(canvas: HTMLCanvasElement, width: number, height: number) {
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}
