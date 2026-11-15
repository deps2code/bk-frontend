// Client for the bomenkomen API (backend repo: bk-backend). The API lives on
// its own origin (VITE_API_URL); the session is an HttpOnly cookie, so every
// call goes with credentials. Without VITE_API_URL the game runs offline on
// the bundled data files and accounts are hidden.

const RAW = import.meta.env.VITE_API_URL;

/** API origin without trailing slash, or null when no backend is configured. */
export const API_URL: string | null = RAW ? RAW.replace(/\/+$/, "") : null;
export const accountsEnabled = API_URL !== null;

/**
 * A failed call. `code` is the backend's stable error code (or "network" /
 * "no_backend"); the UI turns it into text via the i18n dictionary.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /** Input field a validation error refers to. */
    readonly field?: string,
    /** Seconds until a rate-limited call may be retried. */
    readonly retryAfter?: number,
  ) {
    super(code);
  }
}

type Listener = () => void;
const unauthenticated = new Set<Listener>();

/** Called whenever the API says the session is gone (401). */
export function onUnauthenticated(l: Listener): () => void {
  unauthenticated.add(l);
  return () => unauthenticated.delete(l);
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!API_URL) throw new ApiError(0, "no_backend");
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, {
      method,
      credentials: "include",
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network");
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // not JSON (proxy error page etc.)
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; field?: string } } | null)?.error;
    const retry = Number(res.headers.get("Retry-After"));
    if (res.status === 401) unauthenticated.forEach((l) => l());
    throw new ApiError(res.status, err?.code ?? `http_${res.status}`, err?.field, retry > 0 ? retry : undefined);
  }
  return data as T;
}

/** Absolute URL for a path the API handed out (e.g. manifest file paths). */
export function apiUrl(path: string): string {
  return `${API_URL ?? ""}${path}`;
}
