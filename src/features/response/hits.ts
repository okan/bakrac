export interface HitRow {
  key: string;
  index: string;
  id: string;
  score: string;
  cells: Record<string, string>;
  document: unknown;
}

export interface HitsTableModel {
  columns: string[];
  rows: HitRow[];
}

const META = ["_index", "_id", "_score"] as const;

function cellValue(value: unknown): string {
  if (value === undefined) return "";
  if (value === null) return "null";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function sourceOf(hit: Record<string, unknown>): Record<string, unknown> {
  const source = hit._source;
  return typeof source === "object" && source !== null && !Array.isArray(source)
    ? (source as Record<string, unknown>)
    : {};
}

/** Builds a table from a search body, or null when the body is not a hits response. */
export function hitsTableFromBody(body: string): HitsTableModel | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body) as unknown;
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const hits = (parsed as { hits?: { hits?: unknown } }).hits?.hits;
  if (!Array.isArray(hits)) return null;
  const items: unknown[] = hits;

  const sourceKeys: string[] = [];
  const seen = new Set<string>();
  const rows: HitRow[] = items.map((item, i) => {
    const hit = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {};
    const source = sourceOf(hit);
    for (const key of Object.keys(source)) {
      if (seen.has(key)) continue;
      seen.add(key);
      sourceKeys.push(key);
    }
    const cells: Record<string, string> = {};
    for (const key of Object.keys(source)) cells[key] = cellValue(source[key]);
    return {
      key: `${cellValue(hit._index)}/${cellValue(hit._id)}/${i}`,
      index: cellValue(hit._index),
      id: cellValue(hit._id),
      score: hit._score === undefined || hit._score === null ? "" : cellValue(hit._score),
      cells,
      document: item,
    };
  });

  return { columns: [...META, ...sourceKeys], rows };
}

export function formatHitDocument(document: unknown): string {
  return JSON.stringify(document, null, 2);
}
