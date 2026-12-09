/**
 * Request classification shared by the editor, the backends and cURL export.
 * Keep this the single place that knows which endpoints take NDJSON and which
 * POST endpoints only read.
 */

function pathSegments(path: string): string[] {
  return path.split("?")[0].replace(/^\/+/, "").split("/").filter(Boolean);
}

export function isNdjsonPath(path: string): boolean {
  const segs = pathSegments(path);
  return segs.some((s, i) => s === "_bulk" || s === "_msearch" || (s === "_monitoring" && segs[i + 1] === "bulk"));
}

const READ_ONLY_POST_ENDPOINTS = new Set([
  "_search",
  "_count",
  "_msearch",
  "_mget",
  "_field_caps",
  "_validate",
  "_explain",
  "_analyze",
  "_sql",
  "_query",
  "_esql",
  "_eql",
  "_async_search",
  "_termvectors",
  "_mtermvectors",
  "_render",
  "_knn_search",
  "_terms_enum",
  "_search_shards",
  "_resolve",
  "_pit",
  "_rank_eval",
  "_search_template",
]);

/**
 * DELETEs of short-lived search state (scroll contexts, point-in-time,
 * async search results) that change no data.
 */
function isEphemeralDelete(segs: string[]): boolean {
  const [a, b] = segs;
  return (
    (a === "_search" && b === "scroll") ||
    a === "_pit" ||
    a === "_async_search" ||
    (a === "_eql" && b === "search") ||
    ((a === "_query" || a === "_esql") && b === "async") ||
    (a === "_sql" && b === "close")
  );
}

/**
 * Whether a request writes to the cluster. Used to refresh cached index lists
 * and mappings afterwards, and to ask for confirmation on production.
 */
export function isWriteRequest(method: string, path: string): boolean {
  const m = method.toUpperCase();
  if (m === "GET" || m === "HEAD") return false;
  const segs = pathSegments(path);
  if (m === "DELETE") return !isEphemeralDelete(segs);
  if (m === "POST") return !segs.some((s) => READ_ONLY_POST_ENDPOINTS.has(s));
  return true;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Number of `delete` actions in a `_bulk` body; action lines are followed by a source line except for deletes. */
function countBulkDeletes(body: string): number {
  const lines = body.split("\n").filter((l) => l.trim() !== "");
  let deletes = 0;
  for (let i = 0; i < lines.length;) {
    const action = parseJson(lines[i]);
    const kind = action && typeof action === "object" ? Object.keys(action)[0] : undefined;
    if (kind === "delete") {
      deletes++;
      i += 1;
    } else {
      i += 2;
    }
  }
  return deletes;
}

function removedIndices(body: string): string[] {
  const parsed = parseJson(body) as
    { actions?: Array<Record<string, { index?: string; indices?: string[] }>> } | undefined;
  const out: string[] = [];
  for (const action of parsed?.actions ?? []) {
    const r = action?.remove_index;
    if (!r) continue;
    if (r.index) out.push(r.index);
    if (Array.isArray(r.indices)) out.push(...r.indices);
  }
  return out;
}

/**
 * Why a write cannot be undone, or null when it can. Looks at the body too,
 * because `_bulk` deletes and `_aliases` index removals hide in the payload.
 */
export function irreversibleReason(method: string, path: string, body = ""): string | null {
  const m = method.toUpperCase();
  const segs = pathSegments(path);
  if (m === "DELETE") return isEphemeralDelete(segs) ? null : "deletes data";
  if (segs.includes("_delete_by_query")) return "deletes every matching document";
  if (segs.includes("_update_by_query")) return "rewrites every matching document";
  if (segs.includes("_reset") && (segs[0] === "_transform" || segs[0] === "_ml")) return "deletes the job's results";
  return payloadReason(segs, body);
}

function payloadReason(segs: string[], body: string): string | null {
  if (segs.includes("_bulk")) {
    const n = countBulkDeletes(body);
    if (n > 0) return `contains ${n} delete action${n === 1 ? "" : "s"}`;
  }
  if (segs[0] === "_aliases") {
    const removed = removedIndices(body);
    if (removed.length) return `removes ${removed.length === 1 ? "index" : "indices"} ${removed.join(", ")}`;
  }
  return null;
}
