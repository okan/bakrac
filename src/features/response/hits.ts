import { JsonNumber, stringifyJson } from "@/core/jsonValue";

export const PAGE_SIZE = 100;
export const MAX_SOURCE_COLUMNS = 50;
const CELL_LIMIT = 256;
const META = ["_index", "_id", "_score"];

export function searchHits(value: unknown): unknown[] | undefined {
  if (typeof value !== "object" || value === null) return;
  const items = (value as { hits?: { hits?: unknown } }).hits?.hits;
  return Array.isArray(items) ? items : undefined;
}

function fields(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Keep the same columns on every page. Stop scanning after the first omitted field. */
export function hitColumns(hits: unknown[]) {
  const columns = [...META];
  const seen = new Set(META);
  for (const hit of hits) {
    const source = fields(fields(hit)._source);
    for (const key of Object.keys(source)) {
      if (seen.has(key)) continue;
      if (columns.length === META.length + MAX_SOURCE_COLUMNS) return { columns, limited: true };
      seen.add(key);
      columns.push(key);
    }
  }
  return { columns, limited: false };
}

function preview(value: unknown): string {
  if (value === undefined) return "";
  const text = typeof value === "string" ? value : value instanceof JsonNumber ? value.raw : stringifyJson(value);
  return text.length > CELL_LIMIT ? text.slice(0, CELL_LIMIT - 1) + "…" : text;
}

/** Only materialize the visible page. The detail pane still gets the entire hit. */
export function hitRows(hits: unknown[], columns: string[], start: number) {
  return hits.slice(start, start + PAGE_SIZE).map((document, offset) => {
    const hit = fields(document);
    const source = fields(hit._source);
    const cells = columns.map((column, i) => {
      const record = i < META.length ? hit : source;
      if (!Object.prototype.hasOwnProperty.call(record, column)) return "";
      const value = record[column];
      return column === "_score" && value === null ? "" : preview(value);
    });
    return { index: start + offset, cells, document };
  });
}
