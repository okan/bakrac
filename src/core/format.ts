/** Returns null when the body cannot be parsed so callers leave it alone. */
export function formatBody(body: string, ndjson = false): string | null {
  const trimmed = body.trim();
  if (!trimmed) return null;
  if (ndjson) return compactLines(trimmed);
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    /* fall through to NDJSON for bodies typed without a matching path */
  }
  return trimmed.includes("\n") ? compactLines(trimmed) : null;
}

function compactLines(text: string): string | null {
  const lines = text.split("\n").filter((l) => l.trim() !== "");
  try {
    return lines.map((l) => JSON.stringify(JSON.parse(l))).join("\n");
  } catch {
    return null;
  }
}

export function tryPrettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
