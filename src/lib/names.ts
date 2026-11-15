// Tree names given by players. GET /names (all names, revalidated by ETag)
// fills a map keyed by the dataset tree id (details.json `t.id`); the tree
// card also fetches the one tree it shows, for who named it and when.

import { createStore } from "../game/store";
import { accountsEnabled, api } from "./api";
import { countNamedTree } from "./auth";

export const names = createStore<{ byId: ReadonlyMap<string, string> }>({ byId: new Map() });

export async function loadNames(): Promise<void> {
  if (!accountsEnabled) return;
  const r = await api<{ rev: number; names: Record<string, string> }>("GET", "/names");
  names.set({ byId: new Map(Object.entries(r.names)) });
}

function remember(treeId: string, name: string | null) {
  const cur = names.get().byId;
  if ((cur.get(treeId) ?? null) === name) return;
  const next = new Map(cur);
  if (name === null) next.delete(treeId);
  else next.set(treeId, name);
  names.set({ byId: next });
}

export interface TreeName {
  name: string;
  namedBy: string;
  namedAt: string;
}

/** The tree's current name from the API (null = unnamed); updates the map. */
export async function fetchTreeName(treeId: string): Promise<TreeName | null> {
  const t = await api<{ name: string | null; namedBy: string | null; namedAt: string | null }>(
    "GET",
    `/trees/${encodeURIComponent(treeId)}`,
  );
  remember(treeId, t.name);
  return t.name ? { name: t.name, namedBy: t.namedBy ?? "", namedAt: t.namedAt ?? "" } : null;
}

/** Name an unnamed tree (verified accounts only). Throws ApiError. */
export async function claimName(treeId: string, name: string): Promise<TreeName> {
  const r = await api<TreeName & { treeId: string }>("PUT", `/trees/${encodeURIComponent(treeId)}/name`, { name });
  remember(treeId, r.name);
  countNamedTree();
  return { name: r.name, namedBy: r.namedBy, namedAt: r.namedAt };
}
