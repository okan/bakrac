import type { Diagnostic } from "@codemirror/lint";
import type { ParsedRequest } from "@/core/parser";
import { KEYWORD_TYPES, TEXT_TYPES, indexExprForPath, type FieldInfo } from "@/features/connections";
import { AGG_TYPES } from "./completions";
import { isNdjsonPath } from "@/core/endpoints";
import { parseJson, type JsonNode } from "@/core/json";

/** Larger bodies (pasted bulk data, say) are not linted, to keep typing fast. */
const MAX_LINT_LENGTH = 200_000;

/** Term-level queries: they match exact values, so on a text field they look for analyzed tokens. */
const TERM_LEVEL_QUERIES = new Set(["term", "terms", "prefix", "wildcard", "regexp", "fuzzy"]);
const TEXT_AGGS = new Set(["significant_text", "categorize_text"]);
const AGG_CONTAINERS = new Set(["aggs", "aggregations"]);
const SORT_SPECIALS = new Set(["_score", "_doc", "_geo_distance", "_script", "_shard_doc"]);

/**
 * The body as the linter sees it: comment lines and inline comments blanked,
 * and `${name}` placeholders outside strings turned into a number (the value
 * is inserted raw there). Nothing moves, so offsets match the editor.
 */
export function maskBody(text: string): string {
  const out = text.split("");
  let inString = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"' || ch === "\n") inString = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      i++;
      continue;
    }
    const skip = commentEnd(text, i) ?? placeholderEnd(text, i);
    if (skip === null) {
      i++;
      continue;
    }
    blank(out, i, skip, text[i] === "$" ? "0" : " ");
    i = skip;
  }
  return out.join("");
}

function blank(out: string[], from: number, to: number, first: string) {
  for (let i = from; i < to; i++) if (out[i] !== "\n") out[i] = " ";
  if (first !== " ") out[from] = first;
}

function commentEnd(text: string, i: number): number | null {
  const ch = text[i];
  const next = text[i + 1];
  if (ch === "/" && next === "*") {
    const end = text.indexOf("*/", i + 2);
    return end === -1 ? text.length : end + 2;
  }
  const lineStart = text.lastIndexOf("\n", i - 1) + 1;
  const lineComment = (ch === "/" && next === "/") || (ch === "#" && text.slice(lineStart, i).trim() === "");
  if (!lineComment) return null;
  const newline = text.indexOf("\n", i);
  return newline === -1 ? text.length : newline;
}

/** `$${name}` is sent as literal text and stays. */
function placeholderEnd(text: string, i: number): number | null {
  if (text[i] !== "$" || text[i + 1] !== "{" || text[i - 1] === "$") return null;
  const m = /^\$\{[A-Za-z_][A-Za-z0-9_.-]*\}/.exec(text.slice(i, i + 200));
  return m ? i + m[0].length : null;
}

function valueRanges(masked: string, ndjson: boolean): Array<[number, number]> {
  if (!ndjson) return [[0, masked.length]];
  const ranges: Array<[number, number]> = [];
  let start = 0;
  for (const line of masked.split("\n")) {
    if (line.trim()) ranges.push([start, start + line.length]);
    start += line.length + 1;
  }
  return ranges;
}

/** `getFields` is only asked for targets whose bodies use fields in a way that depends on the mapping. */
export async function lintRequests(
  requests: ParsedRequest[],
  slice: (from: number, to: number) => string,
  getFields: (indexExpr: string) => Promise<FieldInfo[]>,
): Promise<Diagnostic[]> {
  const errors: Diagnostic[] = [];
  const warnings: Array<Promise<Diagnostic[]>> = [];
  for (const r of requests) {
    if (!r.body || r.bodyTo - r.bodyFrom > MAX_LINT_LENGTH) continue;
    const { values, error } = lintBody(r, slice(r.bodyFrom, r.bodyTo));
    if (error) {
      errors.push(error);
      continue;
    }
    const uses = values.flatMap((v) => fieldUses(v));
    if (uses.length)
      warnings.push(
        getFields(indexExprForPath(r.path)).then(
          (fields) => fieldDiagnostics(uses, fields),
          () => [],
        ),
      );
  }
  return [...errors, ...(await Promise.all(warnings)).flat()];
}

export function lintBody(r: ParsedRequest, body: string): { values: JsonNode[]; error?: Diagnostic } {
  const masked = maskBody(body);
  const values: JsonNode[] = [];
  for (const [from, to] of valueRanges(masked, isNdjsonPath(r.path))) {
    const result = parseJson(masked, from, to);
    if ("error" in result) {
      const { error } = result;
      return {
        values,
        error: { from: r.bodyFrom + error.from, to: r.bodyFrom + error.to, severity: "error", message: error.message },
      };
    }
    values.push(shift(result.value, r.bodyFrom));
  }
  return { values };
}

function shift(node: JsonNode, by: number): JsonNode {
  switch (node.kind) {
    case "object":
      return {
        ...node,
        from: node.from + by,
        to: node.to + by,
        members: node.members.map((m) => ({
          ...m,
          keyFrom: m.keyFrom + by,
          keyTo: m.keyTo + by,
          value: shift(m.value, by),
        })),
      };
    case "array":
      return { ...node, from: node.from + by, to: node.to + by, items: node.items.map((n) => shift(n, by)) };
    default:
      return { ...node, from: node.from + by, to: node.to + by };
  }
}

interface FieldUse {
  name: string;
  from: number;
  to: number;
  /** "term": in a term-level query; "aggregate": as an aggregation's field or a sort key. */
  use: "term" | "aggregate";
}

export function fieldUses(node: JsonNode, inAggs = false): FieldUse[] {
  if (node.kind === "array") return node.items.flatMap((n) => fieldUses(n, inAggs));
  if (node.kind !== "object") return [];
  return node.members.flatMap((m) => [
    ...memberUses(m.key, m.value, inAggs),
    ...fieldUses(m.value, inAggs || AGG_CONTAINERS.has(m.key)),
  ]);
}

function memberUses(key: string, value: JsonNode, inAggs: boolean): FieldUse[] {
  if (value.kind !== "object") return key === "sort" ? sortUses(value) : [];
  // An aggregation names its field in "field"; checked first because `terms` and `range` are queries too.
  const field = value.members.find((m) => m.key === "field")?.value;
  if (inAggs && AGG_TYPES.includes(key) && field?.kind === "string") {
    return TEXT_AGGS.has(key) ? [] : [{ name: field.value, from: field.from, to: field.to, use: "aggregate" }];
  }
  if (TERM_LEVEL_QUERIES.has(key))
    return value.members.map((m) => ({ name: m.key, from: m.keyFrom, to: m.keyTo, use: "term" }));
  return key === "sort" ? sortUses(value) : [];
}

/** Fields in `"sort": "f"`, `["f", {"g": "asc"}]` or `{"f": {...}}`. */
function sortUses(value: JsonNode): FieldUse[] {
  const items = value.kind === "array" ? value.items : [value];
  return items
    .flatMap((item): FieldUse[] => {
      if (item.kind === "string") return [{ name: item.value, from: item.from, to: item.to, use: "aggregate" }];
      if (item.kind !== "object") return [];
      return item.members.map((m) => ({ name: m.key, from: m.keyFrom, to: m.keyTo, use: "aggregate" }));
    })
    .filter((u) => !SORT_SPECIALS.has(u.name));
}

/** Unknown fields are left alone. */
export function fieldDiagnostics(uses: FieldUse[], fields: FieldInfo[]): Diagnostic[] {
  const byName = new Map(fields.map((f) => [f.name, f]));
  const out: Diagnostic[] = [];
  for (const u of uses) {
    const field = byName.get(u.name);
    const message = field && mismatch(u, field, fields);
    if (message) out.push({ from: u.from, to: u.to, severity: "warning", message });
  }
  return out;
}

function mismatch(u: FieldUse, field: FieldInfo, fields: FieldInfo[]): string | null {
  const isText = TEXT_TYPES.has(field.type);
  const keyword = fields.find((f) => f.name.startsWith(`${u.name}.`) && KEYWORD_TYPES.has(f.type))?.name;
  if (u.use === "term") {
    if (!isText) return null;
    const instead = keyword ? `Use "${keyword}" for exact values, or a match query.` : "Use a match query instead.";
    return `"${u.name}" is a text field, so this matches its analyzed tokens, not the original value. ${instead}`;
  }
  if (field.aggregatable !== false) return null;
  const instead = keyword ? ` Use "${keyword}".` : "";
  return isText
    ? `"${u.name}" is a text field and cannot be used to aggregate or sort.${instead}`
    : `"${u.name}" cannot be used to aggregate or sort: it has no doc values.${instead}`;
}
