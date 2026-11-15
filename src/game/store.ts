// Tiny pub/sub store bridging the game loop and the React HUD. The loop
// writes at a throttled rate (a few Hz); React reads via useSyncExternalStore.

import type { PerfSummary } from "./perf";

type Listener = () => void;

export interface Store<T> {
  get(): T;
  set(patch: Partial<T>): void;
  subscribe(listener: Listener): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      listeners.forEach((l) => l());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export interface HudState {
  fps: number;
  /** Player position, RD New meters. */
  x: number;
  y: number;
  chunkX: number;
  chunkY: number;
  /** Camera scale, CSS px per meter. */
  scale: number;
  /** World data still loading (index + trees). */
  loading: boolean;
  error: string | null;
  chunksLoaded: number;
  treesDrawn: number;
  /** Nearest street name and the neighbourhood around the player. */
  street: string | null;
  buurt: string | null;
  /** Debug overlay on (G): grid, collision masks, debug panel. */
  debug: boolean;
  /** Frame profile for the debug panel (null while the overlay is off). */
  perf: DebugPerf | null;
}

export interface DebugPerf extends PerfSummary {
  /** Main canvas size in device px, and the device pixel ratio used. */
  canvasW: number;
  canvasH: number;
  dpr: number;
  /** State of each debug experiment, in key order (1–6). */
  experiments: boolean[];
}

export const hud = createStore<HudState>({
  fps: 0, x: 0, y: 0, chunkX: 0, chunkY: 0, scale: 0,
  loading: true, error: null, chunksLoaded: 0, treesDrawn: 0,
  street: null, buurt: null, debug: false, perf: null,
});

export type Mode = "walk" | "bike";
const MODE_KEY = "bomenkomen.mode";
const NIGHT_KEY = "bomenkomen.night";

/** Player choices that outlive a session (per browser): walk/bike, day/night. */
export const controls = createStore<{ mode: Mode; night: boolean }>({
  mode: read(MODE_KEY) === "bike" ? "bike" : "walk",
  night: read(NIGHT_KEY) === "1",
});
controls.subscribe(() => {
  try {
    localStorage.setItem(MODE_KEY, controls.get().mode);
    localStorage.setItem(NIGHT_KEY, controls.get().night ? "1" : "0");
  } catch {
    // storage blocked (private mode): the choice just isn't remembered
  }
});

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Numeric facts of the selected tree (strings come from details.json). */
export interface TreeFacts {
  /** Index into trees.bin / details.json. */
  index: number;
  archetype: number;
  /** Meters, rounded. */
  height: number;
  heightEstimated: boolean;
  /** Kiemjaar; 0 = unknown. */
  year: number;
  monumental: boolean;
}

export const selection = createStore<{ tree: TreeFacts | null }>({ tree: null });
