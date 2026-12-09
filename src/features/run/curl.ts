import type { Connection } from "@/features/connections";
import type { ParsedRequest } from "@/core/parser";
import { isNdjsonPath } from "@/core/endpoints";
import { stripTrailingSlashes } from "@/core/text";

function shellQuote(s: string) {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export function toCurl(req: ParsedRequest, conn: Connection | null): string {
  const base = stripTrailingSlashes(conn?.url ?? "http://localhost:9200");
  const path = req.path.startsWith("/") ? req.path : `/${req.path}`;
  const parts = [`curl -X${req.method}`, shellQuote(base + path)];
  if (conn?.authType === "basic") {
    parts.push(`-u ${shellQuote(`${conn.username ?? ""}`)}`);
  }
  if (req.body) {
    const ndjson = isNdjsonPath(req.path);
    parts.push(`-H ${shellQuote(`Content-Type: ${ndjson ? "application/x-ndjson" : "application/json"}`)}`);
    const body = ndjson && !req.body.endsWith("\n") ? req.body + "\n" : req.body;
    parts.push(`-d ${shellQuote(body)}`);
  }
  return parts.join(" \\\n  ");
}
