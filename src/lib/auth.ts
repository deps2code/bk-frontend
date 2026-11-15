// The signed-in account. The session itself is an HttpOnly cookie the page
// can't read; this store mirrors GET /me so the UI knows who is playing.

import { createStore } from "../game/store";
import { accountsEnabled, api, onUnauthenticated } from "./api";

export interface Me {
  id: string;
  username: string;
  email: string;
  verified: boolean;
  role: "user" | "admin";
  createdAt: string;
  namedTrees: number;
}

export interface MyTree {
  treeId: string;
  name: string;
  namedAt: string;
  species: string | null;
  street: string | null;
  x: number;
  y: number;
}

export const auth = createStore<{ me: Me | null; checked: boolean }>({
  me: null,
  // without a backend there is nothing to check
  checked: !accountsEnabled,
});

onUnauthenticated(() => {
  if (auth.get().me) auth.set({ me: null });
});

/** Ask the API who we are (a session cookie may survive from earlier). */
export async function refreshMe(): Promise<void> {
  if (!accountsEnabled) return;
  try {
    // /auth/session answers {me: null} for guests instead of a 401
    const { me } = await api<{ me: Me | null }>("GET", "/auth/session");
    auth.set({ me, checked: true });
  } catch (e) {
    console.warn("bomenkomen: session check failed", e);
    auth.set({ me: null, checked: true });
  }
}

export async function login(identifier: string, password: string): Promise<Me> {
  const me = await api<Me>("POST", "/auth/login", { identifier, password });
  auth.set({ me });
  return me;
}

export async function register(username: string, email: string, password: string): Promise<Me> {
  const me = await api<Me>("POST", "/auth/register", { username, email, password });
  auth.set({ me });
  return me;
}

export async function logout(): Promise<void> {
  try {
    await api("POST", "/auth/logout");
  } finally {
    auth.set({ me: null });
  }
}

export async function updateProfile(patch: { username?: string; email?: string; currentPassword?: string }): Promise<Me> {
  const me = await api<Me>("PATCH", "/me", patch);
  auth.set({ me });
  return me;
}

export function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  return api("PUT", "/me/password", { currentPassword, newPassword });
}

export async function deleteAccount(password: string): Promise<void> {
  await api("DELETE", "/me", { password });
  auth.set({ me: null });
}

export async function myTrees(): Promise<MyTree[]> {
  return (await api<{ trees: MyTree[] }>("GET", "/me/trees")).trees;
}

/** Bump the cached count after naming a tree (saves a /me round trip). */
export function countNamedTree() {
  const me = auth.get().me;
  if (me) auth.set({ me: { ...me, namedTrees: me.namedTrees + 1 } });
}
