// Ground tiles: the ground layer (see ground.ts) rasterized into 512 px
// tiles per zoom bucket, snapshotted as ImageBitmaps and blitted each frame.
// Zoomed out, the simplified building blocks are baked in too (`buildings`).
// Buckets step by √2 in device px per meter; a tile is drawn scaled within
// ±19% of its bucket. Tiles are keyed on the world grid, not chunks, so their
// pixel size stays bounded at any zoom.

import type { Camera } from "../camera";
import { chunkOf, type World } from "../world";
import type { Chunk } from "../worldFormat";
import { SHADOW_REACH } from "./shadows";
import { paintBlocks, paintGround } from "./ground";
import { BLOCK_REACH } from "./buildingBlocks";
import { BASE_GROUND } from "./palette";
import { perf, S } from "../perf";

const TILE_PX = 512;
const MAX_TILES = 64;
const RENDERS_PER_FRAME = 6;
/** Tile rendering stops for the frame after this many ms (at least one tile renders). */
const RENDER_BUDGET_MS = 5;

interface Tile {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  /** Snapshot that is blitted (cheaper than an OffscreenCanvas source in
   *  Firefox); null where OffscreenCanvas is unavailable. */
  bitmap: ImageBitmap | null;
  /** False while a chunk it needs was still loading: re-render later. */
  complete: boolean;
  used: number;
}

export class GroundCache {
  private tiles = new Map<string, Tile>();
  private frame = 0;

  /** Blit the visible tiles; `buildings` = with the simplified buildings baked in. */
  draw(ctx: CanvasRenderingContext2D, cam: Camera, dpr: number, world: World, buildings: boolean) {
    this.frame++;
    const t0 = performance.now();
    let tileMs = 0;
    const s = cam.scale * dpr; // device px per meter
    const bucket = 2 ** (Math.round(Math.log2(s) * 2) / 2);
    const tileM = TILE_PX / bucket;
    const b = cam.bounds();
    const X = (wx: number) => Math.round(cam.sx(wx) * dpr);
    const Y = (wy: number) => Math.round(cam.sy(wy) * dpr);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = BASE_GROUND;
    ctx.fillRect(0, 0, cam.viewW * dpr, cam.viewH * dpr);
    ctx.imageSmoothingEnabled = true;

    let renders = 0;
    for (let ty = Math.floor(b.minY / tileM); ty * tileM <= b.maxY; ty++) {
      for (let tx = Math.floor(b.minX / tileM); tx * tileM <= b.maxX; tx++) {
        const key = `${bucket}|${buildings ? 1 : 0}|${tx}|${ty}`;
        let tile = this.tiles.get(key);
        if ((!tile || !tile.complete) && renders < RENDERS_PER_FRAME && (renders === 0 || tileMs < RENDER_BUDGET_MS)) {
          const r0 = performance.now();
          tile = this.render(tile, tx, ty, tileM, bucket, world, buildings);
          tileMs += performance.now() - r0;
          this.tiles.set(key, tile);
          renders++;
        }
        if (!tile) continue;
        tile.used = this.frame;
        // integer device-pixel edges shared with the neighbours: no seams
        const x0 = X(tx * tileM), x1 = X((tx + 1) * tileM);
        const y0 = Y((ty + 1) * tileM), y1 = Y(ty * tileM);
        ctx.drawImage(tile.bitmap ?? tile.canvas, x0, y0, x1 - x0, y1 - y0);
        perf.n.tilesDrawn++;
      }
    }
    this.evict();
    perf.n.tilesRendered += renders;
    perf.n.tilesCached = this.tiles.size;
    perf.add(S.tiles, tileMs);
    perf.add(S.ground, performance.now() - t0 - tileMs);
  }

  private render(
    prev: Tile | undefined,
    tx: number,
    ty: number,
    tileM: number,
    bucket: number,
    world: World,
    buildings: boolean,
  ): Tile {
    const canvas = prev?.canvas ?? makeCanvas(TILE_PX);
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = BASE_GROUND;
    ctx.fillRect(0, 0, TILE_PX, TILE_PX);

    // chunks touching the tile, widened by the longest shadow (ground) or
    // the farthest-reaching building silhouette (blocks)
    const x0 = tx * tileM, y0 = ty * tileM;
    const state = { complete: world.ready && world.trees !== null };
    const ground = this.chunksNear(world, x0, y0, tileM, SHADOW_REACH, state);
    const place = (c: Chunk) =>
      ctx.setTransform(bucket, 0, 0, -bucket, (c.ox - x0) * bucket, (y0 + tileM - c.oy) * bucket);

    paintGround(ctx, ground, world.trees, place);
    if (buildings) paintBlocks(ctx, this.chunksNear(world, x0, y0, tileM, BLOCK_REACH, state), place);
    const complete = state.complete;
    prev?.bitmap?.close();
    // transferring blanks the canvas, which is fine: a re-render repaints it all
    const bitmap = "transferToImageBitmap" in canvas ? canvas.transferToImageBitmap() : null;
    return { canvas, bitmap, complete, used: this.frame };
  }

  /** Loaded chunks within `reach` m of the tile; clears `state.complete` if one is still loading. */
  private chunksNear(world: World, x0: number, y0: number, tileM: number, reach: number, state: { complete: boolean }) {
    const out: Chunk[] = [];
    for (let cy = chunkOf(y0 - reach); cy <= chunkOf(y0 + tileM + reach); cy++) {
      for (let cx = chunkOf(x0 - reach); cx <= chunkOf(x0 + tileM + reach); cx++) {
        const c = world.chunkAt(cx, cy);
        if (c) out.push(c);
        else if (world.isPending(cx, cy)) state.complete = false;
      }
    }
    return out;
  }


  private evict() {
    if (this.tiles.size <= MAX_TILES) return;
    const byAge = [...this.tiles.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [key, t] of byAge) {
      if (this.tiles.size <= MAX_TILES) break;
      if (t.used < this.frame) {
        t.bitmap?.close();
        this.tiles.delete(key);
      }
    }
  }
}

function makeCanvas(size: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(size, size);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  return c;
}

