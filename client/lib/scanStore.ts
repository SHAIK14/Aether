import { emptyGroup, type ScanGroup } from "@/lib/scanAtoms";

const KEY = "aether.scans.v1";

export type SavedScan = {
  id: string;
  name: string;
  groups: ScanGroup[];
  updatedAt: string;
};

type Store = { defaultId: string | null; items: SavedScan[] };

function blank(): Store {
  return { defaultId: null, items: [] };
}

function read(): Store {
  if (typeof window === "undefined") return blank();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return blank();
    const parsed = JSON.parse(raw) as Store;
    if (!Array.isArray(parsed.items)) return blank();
    return parsed;
  } catch {
    return blank();
  }
}

function write(s: Store) {
  window.localStorage.setItem(KEY, JSON.stringify(s));
}

export function listScans(): Store {
  return read();
}

export function loadDefaultGroups(): { scan: SavedScan | null; groups: ScanGroup[] } {
  const s = read();
  const scan = s.items.find((i) => i.id === s.defaultId) ?? s.items[0] ?? null;
  return { scan, groups: scan?.groups?.length ? scan.groups : [emptyGroup()] };
}

export function saveScan(name: string, groups: ScanGroup[], id?: string): SavedScan {
  const s = read();
  const now = new Date().toISOString();
  if (id) {
    const i = s.items.findIndex((x) => x.id === id);
    if (i >= 0) {
      s.items[i] = { ...s.items[i], name, groups, updatedAt: now };
      write(s);
      return s.items[i];
    }
  }
  const item: SavedScan = { id: crypto.randomUUID(), name: name.trim() || "Untitled", groups, updatedAt: now };
  s.items.unshift(item);
  if (!s.defaultId) s.defaultId = item.id;
  write(s);
  return item;
}

export function setDefaultScan(id: string) {
  const s = read();
  if (s.items.some((i) => i.id === id)) {
    s.defaultId = id;
    write(s);
  }
}

export function deleteScan(id: string) {
  const s = read();
  s.items = s.items.filter((i) => i.id !== id);
  if (s.defaultId === id) s.defaultId = s.items[0]?.id ?? null;
  write(s);
}
