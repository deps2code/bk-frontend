// Simplified ("averaged") buildings for zoomed-out views. Below
// SIMPLE_MAX_SCALE px/m, buildings that touch — share a corner within JOIN m,
// as terraced houses and closed city blocks do — are merged into one block
// with one height (the area-weighted mean of their visual heights) and one
// wall and one roof colour (area-weighted means), without windows or
// outlines. Blocks are baked into the ground tiles back to front
// (groundCache.ts), so a zoomed-out frame draws no buildings at all; the scene
// pass only draws trees, lamps and road users on top. At night the block
// silhouettes go into the light map (night.ts).

import { CHUNK_SIZE, OBJECT_MARGIN } from "../world";
import type { Building, Chunk } from "../worldFormat";
import { buildingColors, quadTo } from "./buildings";
import { HEIGHT_FACTOR, visualHeight } from "./geometry";

/** Draw simplified, baked buildings below this zoom (CSS px/m); windows start here. */
export const SIMPLE_MAX_SCALE = 5;
/** Footprints whose corners are this close (m) belong to the same block. */
const JOIN = 0.5;
/** How far a block's silhouette can reach outside its chunk, m. */
export const BLOCK_REACH = OBJECT_MARGIN + visualHeight(120) * HEIGHT_FACTOR;

type RGB = [number, number, number];

export interface Block {
  /** South edge (lowest footprint y), chunk-local m: the back-to-front key. */
  minY: number;
  /** Silhouette bounds (footprints + lifted roof), chunk-local m. */
  minX: number;
  maxX: number;
  maxY: number;
  /** Visible walls by shade: lit (west-facing), mid, dark (east-facing). */
  walls: (Path2D | null)[];
  wallColors: string[];
  roof: Path2D;
  roofColor: string;
}

const cache = new WeakMap<Chunk, Block[]>();

/** The chunk's buildings merged into blocks, back (north) to front. Cached on the chunk. */
export function blocksOf(c: Chunk): Block[] {
  let blocks = cache.get(c);
  if (blocks) return blocks;
  blocks = groups(c.buildings).map((g) => makeBlock(g.map((i) => c.buildings[i])));
  blocks.sort((a, z) => z.minY - a.minY);
  cache.set(c, blocks);
  return blocks;
}

/** Paint a block with the chunk-local-meters transform already set. */
export function paintBlock(ctx: CanvasRenderingContext2D, b: Block) {
  for (let i = 0; i < 3; i++) {
    const p = b.walls[i];
    if (!p) continue;
    ctx.fillStyle = b.wallColors[i];
    ctx.fill(p);
  }
  ctx.fillStyle = b.roofColor;
  ctx.fill(b.roof); // nonzero: outer rings CCW, holes CW
}

/** Buildings touching each other (corners within JOIN), as index groups (union-find). */
function groups(bs: Building[]): number[][] {
  const parent = bs.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  // corners hashed into JOIN-sized cells; chunk-local coords stay within ±OBJECT_MARGIN of the chunk
  const OFF = OBJECT_MARGIN + 10;
  const W = Math.ceil((CHUNK_SIZE + 2 * OFF) / JOIN);
  const cell = (x: number, y: number) => Math.floor((y + OFF) / JOIN) * W + Math.floor((x + OFF) / JOIN);
  const grid = new Map<number, number[]>(); // cell -> [building, x, y, …]
  bs.forEach((b, i) => {
    for (const r of b.rings) {
      for (let k = 0; k < r.length; k += 2) {
        const key = cell(r[k], r[k + 1]);
        let list = grid.get(key);
        if (!list) grid.set(key, (list = []));
        list.push(i, r[k], r[k + 1]);
      }
    }
  });
  bs.forEach((b, i) => {
    for (const r of b.rings) {
      for (let k = 0; k < r.length; k += 2) {
        const x = r[k], y = r[k + 1];
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const list = grid.get(cell(x + dx * JOIN, y + dy * JOIN));
            if (!list) continue;
            for (let q = 0; q < list.length; q += 3) {
              const j = list[q];
              if (j === i || Math.abs(list[q + 1] - x) > JOIN || Math.abs(list[q + 2] - y) > JOIN) continue;
              const a = find(i), z = find(j);
              if (a !== z) parent[a] = z;
            }
          }
        }
      }
    }
  });
  const byRoot = new Map<number, number[]>();
  bs.forEach((_, i) => {
    const r = find(i);
    const list = byRoot.get(r);
    if (list) list.push(i);
    else byRoot.set(r, [i]);
  });
  return [...byRoot.values()];
}

function makeBlock(bs: Building[]): Block {
  let area = 0, height = 0;
  const wall: RGB = [0, 0, 0], roofRgb: RGB = [0, 0, 0];
  for (const b of bs) {
    const a = Math.max(1, footprintArea(b));
    const { wall: w, roof: r } = buildingColors(b);
    area += a;
    height += a * visualHeight(b.height);
    addRgb(wall, hex(w), a);
    addRgb(roofRgb, hex(r), a);
  }
  const lift = (height / area) * HEIGHT_FACTOR;
  const wallBase = wall.map((v) => v / area) as RGB;

  const walls: (Path2D | null)[] = [null, null, null];
  const roof = new Path2D();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const b of bs) {
    minX = Math.min(minX, b.minX);
    maxX = Math.max(maxX, b.maxX);
    minY = Math.min(minY, b.minY);
    maxY = Math.max(maxY, b.maxY + lift);
    for (const r of b.rings) {
      for (let i = 0; i < r.length; i += 2) {
        const j = (i + 2) % r.length;
        const ax = r[i], ay = r[i + 1];
        const dx = r[j] - ax, dy = r[j + 1] - ay;
        if (dx <= 0.05) continue; // only south-facing walls show (see buildings.ts)
        const nx = dy / Math.hypot(dx, dy);
        const shade = nx < -0.35 ? 0 : nx > 0.35 ? 2 : 1;
        quadTo((walls[shade] ??= new Path2D()), ax, ay, dx, dy, 0, 1, 0, lift);
      }
      roof.moveTo(r[0], r[1] + lift);
      for (let i = 2; i < r.length; i += 2) roof.lineTo(r[i], r[i + 1] + lift);
      roof.closePath();
    }
  }
  return {
    minY,
    minX,
    maxX,
    maxY,
    walls,
    wallColors: [rgb(mixRgb(wallBase, [255, 255, 255], 0.1)), rgb(wallBase), rgb(mixRgb(wallBase, [0, 0, 0], 0.16))],
    roof,
    roofColor: rgb(roofRgb.map((v) => v / area) as RGB),
  };
}

/** Net footprint area (outer rings CCW count positive, holes CW negative), m². */
function footprintArea(b: Building): number {
  let a = 0;
  for (const r of b.rings) {
    for (let i = 0; i < r.length; i += 2) {
      const j = (i + 2) % r.length;
      a += r[i] * r[j + 1] - r[j] * r[i + 1];
    }
  }
  return a / 2;
}

function hex(h: string): RGB {
  const v = parseInt(h.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function addRgb(acc: RGB, c: RGB, w: number) {
  acc[0] += c[0] * w;
  acc[1] += c[1] * w;
  acc[2] += c[2] * w;
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function rgb(c: RGB): string {
  return `rgb(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])})`;
}
