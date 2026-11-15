// The player on its own small canvas at the full device pixel ratio, moved
// over the world canvas with a CSS transform. The world can then render at a
// lower pixel ratio (WORLD_MAX_DPR) while the player stays crisp. The layer is
// always on top of the world; at night it gets a blue tint of its own, since
// the world's light map doesn't reach it.

import { drawPlayer, playerHeightPx, type PlayerView } from "./sprites";

const NIGHT_TINT = "20, 28, 70";
const NIGHT_TINT_ALPHA = 0.45;

export class PlayerLayer {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
  }

  /** Draw the player with feet on screen point (sx, sy), CSS px of the world canvas. */
  draw(sx: number, sy: number, scale: number, view: PlayerView, name: string, maxDpr: number, nightLevel: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const ph = playerHeightPx(scale);
    // room for a sideways bike, the name tag above the head, the shadow below
    const w = Math.ceil(Math.max(120, ph * 2));
    const footY = Math.ceil(Math.max(ph * 1.45, ph + 26)) + 4;
    const h = footY + Math.ceil(ph * 0.2) + 4;
    if (w !== this.w || h !== this.h || dpr !== this.dpr) {
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
    }
    // whole device pixels, so the compositor doesn't resample the sprite
    const tx = Math.round((sx - w / 2) * dpr) / dpr;
    const ty = Math.round((sy - footY) * dpr) / dpr;
    this.canvas.style.transform = `translate(${tx}px, ${ty}px)`;

    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPlayer(g, sx - tx, sy - ty, scale, view, name);
    if (nightLevel > 0) {
      g.globalCompositeOperation = "source-atop";
      g.fillStyle = `rgba(${NIGHT_TINT}, ${NIGHT_TINT_ALPHA * nightLevel})`;
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = "source-over";
    }
  }
}
