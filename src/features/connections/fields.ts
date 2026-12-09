import type { ConnectionInfo } from "@/platform/bindings/ConnectionInfo";
import { esRequest } from "@/platform/backend";

export interface FieldInfo {
  name: string;
  type: string;
  /** False when the field cannot be aggregated or sorted on in some index; undefined when unknown. */
  aggregatable?: boolean;
}

export const NUMERIC_TYPES = new Set([
  "long",
  "integer",
  "short",
  "byte",
  "double",
  "float",
  "half_float",
  "scaled_float",
  "unsigned_long",
]);
export const DATE_TYPES = new Set(["date", "date_nanos"]);
export const KEYWORD_TYPES = new Set(["keyword", "constant_keyword", "wildcard", "version"]);
export const TEXT_TYPES = new Set(["text", "match_only_text", "search_as_you_type"]);
export const GEO_TYPES = new Set(["geo_point", "geo_shape", "point", "shape"]);
export const CONTAINER_TYPES = new Set(["object", "nested"]);

/** Metadata fields, for clusters older than 7.13 that do not flag them in `_field_caps`. */
const METADATA_FIELDS = new Set([
  "_id",
  "_index",
  "_source",
  "_routing",
  "_seq_no",
  "_primary_term",
  "_version",
  "_ignored",
  "_field_names",
  "_doc_count",
  "_tier",
  "_data_stream_timestamp",
  "_feature",
  "_nested_path",
  "_type",
  "_size",
  "_ignored_source",
  "_index_mode",
  "_tsid",
  "_timestamp",
  "_inference_fields",
]);

interface FieldCapsEntry {
  type?: string;
  metadata_field?: boolean;
  aggregatable?: boolean;
}

/**
 * The server already merges mappings across indices, data stream backing indices and runtime
 * fields, so this only drops metadata fields and picks one type when indices disagree.
 */
export function fieldsFromFieldCaps(body: unknown): FieldInfo[] {
  const fields = (body as { fields?: Record<string, Record<string, FieldCapsEntry>> } | null)?.fields;
  if (!fields || typeof fields !== "object") return [];
  const out: FieldInfo[] = [];
  for (const [name, byType] of Object.entries(fields)) {
    const entries = Object.entries(byType ?? {}).filter(([t]) => t !== "unmapped");
    if (!entries.length) continue;
    if (METADATA_FIELDS.has(name) || entries.some(([, e]) => e?.metadata_field === true)) continue;
    const aggregatable = entries.every(([, e]) => typeof e?.aggregatable === "boolean")
      ? entries.every(([, e]) => e.aggregatable)
      : undefined;
    out.push({ name, type: entries[0][1]?.type ?? entries[0][0], aggregatable });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function indexExprForPath(path: string): string {
  const first = path.split("?")[0].replace(/^\/+/, "").split("/")[0];
  if (!first || first.startsWith("_")) return "*";
  return first;
}

/** Resolves to [] when the target does not exist and rejects on other failures so callers can retry later. */
export async function fetchFields(connection: ConnectionInfo, indexExpr: string): Promise<FieldInfo[]> {
  const target = encodeURIComponent(indexExpr).replace(/%2C/g, ",");
  const res = await esRequest({
    connection,
    method: "GET",
    path: `/${target}/_field_caps?fields=*&ignore_unavailable=true&allow_no_indices=true`,
  });
  if (res.status === 404) return [];
  if (res.status >= 300) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  return fieldsFromFieldCaps(JSON.parse(res.body) as unknown);
}

export function indexNamesFromCat(indicesBody: string | null, aliasesBody: string | null): string[] {
  const names = new Set<string>();
  const rows = (body: string | null) => {
    if (!body) return [];
    try {
      const parsed = JSON.parse(body) as unknown;
      return Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : [];
    } catch {
      return [];
    }
  };
  for (const r of rows(indicesBody)) if (typeof r.index === "string") names.add(r.index);
  for (const r of rows(aliasesBody)) if (typeof r.alias === "string") names.add(r.alias);
  return [...names].sort((a, b) => a.localeCompare(b));
}
