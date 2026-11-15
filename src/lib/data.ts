// Where the tree data files come from. With a backend, its manifest names the
// current data version and the (immutable, browser-cached) file URLs; the
// three files are only valid as a set from one version. Without a backend —
// or if it can't be reached — the copies bundled in public/data are used.

import { API_URL, api, apiUrl } from "./api";

export interface DataUrls {
  trees: string;
  details: string;
  search: string;
  source: "api" | "bundled";
}

interface Manifest {
  version: string;
  trees: number;
  files: { trees: string; details: string; search: string };
  namesVersion?: string;
}

let urls: Promise<DataUrls> | null = null;

export function dataUrls(): Promise<DataUrls> {
  urls ??= resolve();
  return urls;
}

function bundled(): DataUrls {
  const base = import.meta.env.BASE_URL;
  return {
    trees: `${base}data/trees.bin`,
    details: `${base}data/details.json`,
    search: `${base}data/search.json`,
    source: "bundled",
  };
}

async function resolve(): Promise<DataUrls> {
  if (!API_URL) return bundled();
  try {
    const m = await api<Manifest>("GET", "/manifest");
    return {
      trees: apiUrl(m.files.trees),
      details: apiUrl(m.files.details),
      search: apiUrl(m.files.search),
      source: "api",
    };
  } catch (e) {
    console.warn("bomenkomen: backend unreachable, using the bundled tree data", e);
    return bundled();
  }
}
