// Frame profiler behind the debug overlay (G). Every frame records main-thread
// milliseconds per section plus a few object counts into a ring buffer; the
// HUD reads a ~1 s summary at 4 Hz and the game paints a frame-time graph
// into a HUD canvas.
//
// Canvas 2D calls are timed as they are issued; the GPU rasterizes later. So a
// frame interval well above the CPU sum points at GPU / compositor load, not
// at our JavaScript. Night-mode work done inside the scene pass (light map
// silhouettes, glows) counts as "scene"; "night" is only begin + apply.
// "debug" is the overlay's own grid + collision masks.

/** Section indices, in graph stacking order (bottom first). */
export const S = {
  update: 0, decode: 1, tiles: 2, ground: 3, labels: 4, scene: 5, night: 6, minimap: 7, debug: 8, rest: 9,
} as const;
const N = 10;
/** Section colours, by index (shared by the graph and the HUD legend). */
export const SECTION_COLORS = [
  "#8e6bd6", "#e0567a", "#e8902a", "#cdb52c", "#5fbf6a", "#3f9be0", "#6f7fe0", "#2fb7b0", "#c46cc0", "#9aa0a6",
];

/**
 * Live A/B switches for comparing render paths: keys 1–2 while the debug
 * overlay (G) is on. Off = the default rendering.
 */
export const experiments = {
  /** 1: render the world at the full device pixel ratio (default: WORLD_MAX_DPR). */
  worldFullDpr: false,
  /** 2: detailed buildings at every zoom (no simplified blocks baked into the tiles). */
  detailedBuildings: false,
};
export type Experiment = keyof typeof experiments;
/** Key order: Digit1 toggles EXPERIMENTS[0], … */
export const EXPERIMENTS: Experiment[] = ["worldFullDpr", "detailedBuildings"];

const HISTORY = 240; // frames in the graph
const WINDOW = 60; // frames in the summary averages
/** A frame interval above this counts as a hitch. */
export const LONG_MS = 25;
const GRAPH_MS = 50; // graph height in ms

export interface PerfCounts {
  /** Scene items after culling (buildings, trees, lamps, agents, player). */
  items: number;
  buildings: number;
  /** 1 when buildings are simplified and baked into the ground tiles. */
  bakedBuildings: number;
  trees: number;
  agents: number;
  lamps: number;
  tilesDrawn: number;
  tilesRendered: number;
  tilesCached: number;
  decodes: number;
}

export interface PerfSummary {
  /** Frame interval (rAF to rAF), ms. */
  frameAvg: number;
  frameMax: number;
  /** Main-thread time we measured per frame, ms. */
  cpuAvg: number;
  cpuMax: number;
  /** Frames over LONG_MS in the graph history. */
  long: number;
  /** Per section, by index of S. */
  avg: number[];
  max: number[];
  /** Counts of the latest frame. */
  counts: PerfCounts;
  tilesPerSec: number;
  decodesPerSec: number;
}

const zeroCounts = (): PerfCounts => ({
  items: 0, buildings: 0, bakedBuildings: 0, trees: 0, agents: 0, lamps: 0,
  tilesDrawn: 0, tilesRendered: 0, tilesCached: 0, decodes: 0,
});

class Perf {
  /** Counts of the frame being recorded; bump fields directly. */
  n = zeroCounts();
  private last = zeroCounts();
  private cur = new Float64Array(N);
  private ms = new Float32Array(HISTORY * N);
  private interval = new Float32Array(HISTORY);
  private tiles = new Uint16Array(HISTORY);
  private decodes = new Uint16Array(HISTORY);
  private head = 0; // next slot to write
  private filled = 0;
  private t = 0;

  /** Add `ms` to section `s` of the current frame. */
  add(s: number, ms: number) {
    this.cur[s] += ms;
  }

  /** Start a lap here. */
  mark() {
    this.t = performance.now();
  }

  /** Add the time since the last mark/lap to section `s`, and start a new lap. */
  lap(s: number) {
    const now = performance.now();
    this.cur[s] += now - this.t;
    this.t = now;
  }

  /** Close the frame: `intervalMs` is the time since the previous frame. */
  endFrame(intervalMs: number) {
    const h = this.head;
    for (let s = 0; s < N; s++) this.ms[h * N + s] = this.cur[s];
    this.interval[h] = intervalMs;
    this.tiles[h] = this.n.tilesRendered;
    this.decodes[h] = this.n.decodes;
    this.head = (h + 1) % HISTORY;
    this.filled = Math.min(HISTORY, this.filled + 1);
    this.cur.fill(0);
    const done = this.last;
    this.last = this.n;
    this.n = done;
    Object.assign(this.n, zeroCounts());
  }

  summary(): PerfSummary {
    const k = Math.min(WINDOW, this.filled);
    const avg = new Array<number>(N).fill(0);
    const max = new Array<number>(N).fill(0);
    let fSum = 0, fMax = 0, cSum = 0, cMax = 0, tiles = 0, decodes = 0;
    for (let j = 1; j <= k; j++) {
      const h = (this.head - j + HISTORY) % HISTORY;
      let cpu = 0;
      for (let s = 0; s < N; s++) {
        const v = this.ms[h * N + s];
        avg[s] += v;
        if (v > max[s]) max[s] = v;
        cpu += v;
      }
      cSum += cpu;
      if (cpu > cMax) cMax = cpu;
      fSum += this.interval[h];
      if (this.interval[h] > fMax) fMax = this.interval[h];
      tiles += this.tiles[h];
      decodes += this.decodes[h];
    }
    let long = 0;
    for (let j = 0; j < this.filled; j++) if (this.interval[j] > LONG_MS) long++;
    const d = Math.max(k, 1);
    const secs = fSum / 1000;
    return {
      frameAvg: fSum / d,
      frameMax: fMax,
      cpuAvg: cSum / d,
      cpuMax: cMax,
      long,
      avg: avg.map((v) => v / d),
      max,
      counts: { ...this.last },
      tilesPerSec: secs > 0 ? tiles / secs : 0,
      decodesPerSec: secs > 0 ? decodes / secs : 0,
    };
  }

  /** Frame-time graph: grey bar = frame interval, stacked colours = sections. */
  drawGraph(canvas: HTMLCanvasElement) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (w === 0 || h === 0) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const g = canvas.getContext("2d")!;
    g.clearRect(0, 0, w, h);
    g.fillStyle = "rgba(255, 255, 255, 0.06)";
    g.fillRect(0, 0, w, h);

    const bw = w / HISTORY;
    const py = h / GRAPH_MS; // px per ms
    for (let j = 0; j < this.filled; j++) {
      const slot = (this.head - this.filled + j + HISTORY) % HISTORY;
      const x = (HISTORY - this.filled + j) * bw;
      const f = this.interval[slot];
      g.fillStyle = f > LONG_MS ? "rgba(255, 90, 80, 0.45)" : "rgba(255, 255, 255, 0.16)";
      g.fillRect(x, h - Math.min(h, f * py), Math.ceil(bw), Math.min(h, f * py));
      let y = h;
      for (let s = 0; s < N; s++) {
        const v = this.ms[slot * N + s] * py;
        if (v <= 0) continue;
        const top = Math.max(0, y - v);
        g.fillStyle = SECTION_COLORS[s];
        g.fillRect(x, top, Math.ceil(bw), y - top);
        y = top;
        if (y <= 0) break;
      }
    }
    // 60 and 30 fps guides
    g.fillStyle = "rgba(255, 255, 255, 0.4)";
    for (const ms of [1000 / 60, 1000 / 30]) g.fillRect(0, Math.round(h - ms * py), w, Math.max(1, dpr / 2));
  }
}

/** The one profiler; a module singleton so loaders and renderers can report without plumbing. */
export const perf = new Perf();
