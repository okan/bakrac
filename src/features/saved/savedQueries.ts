import { parseRequests } from "@/core/parser";
import type { SavedQuery } from "./types";

/**
 * Names match without case or surrounding spaces. I, ı, İ and i count as one
 * letter, so Turkish and English case pairs both match ("İndeks"/"indeks",
 * "IĞDIR"/"ığdır", "INDEX"/"index").
 */
const nameKey = (name: string) =>
  name.trim().toLowerCase().normalize("NFD").replace(/̇/g, "").replace(/ı/g, "i").normalize("NFC");

export function findByName(list: SavedQuery[], name: string): SavedQuery | undefined {
  const key = nameKey(name);
  return list.find((q) => nameKey(q.name) === key);
}

export function upsertSavedQuery(
  list: SavedQuery[],
  name: string,
  text: string,
  now = Date.now(),
): { list: SavedQuery[]; replaced: boolean } {
  const existing = findByName(list, name);
  const next = existing
    ? list.map((q) => (q === existing ? { ...q, name: name.trim(), text, updatedAt: now } : q))
    : [...list, { id: crypto.randomUUID(), name: name.trim(), text, createdAt: now, updatedAt: now }];
  return { list: sortByName(next), replaced: !!existing };
}

export function renameSavedQuery(list: SavedQuery[], id: string, name: string, now = Date.now()): SavedQuery[] {
  return sortByName(list.map((q) => (q.id === id ? { ...q, name: name.trim(), updatedAt: now } : q)));
}

function sortByName(list: SavedQuery[]): SavedQuery[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
}

export function requestLines(text: string): Array<{ method: string; path: string }> {
  return parseRequests(text).map((r) => ({ method: r.method, path: r.path }));
}

export const editorText = (q: SavedQuery) => `# ${q.name}\n${q.text}`;
