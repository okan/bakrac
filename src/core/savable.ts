import { isCommentLine, matchMethodLine, type ParsedRequest } from "./parser";

/**
 * A name comment belongs to the request under it, while requestAtPos counts the
 * gap before a request as part of the previous one.
 */
export function requestBelowComment(doc: string, requests: ParsedRequest[], pos: number): ParsedRequest | null {
  let start = pos === 0 ? 0 : doc.lastIndexOf("\n", pos - 1) + 1;
  for (let first = true; ; first = false) {
    const nl = doc.indexOf("\n", start);
    const end = nl === -1 ? doc.length : nl;
    const line = doc.slice(start, end);
    if (!isCommentLine(line)) {
      if (first || !matchMethodLine(line)) return null;
      return requests.find((r) => r.from >= start && r.from <= end) ?? null;
    }
    if (nl === -1) return null;
    start = nl + 1;
  }
}

export function savableRequests(
  doc: string,
  requests: ParsedRequest[],
): { text: string; suggestedName: string } | null {
  if (!requests.length) return null;
  const first = requests[0];
  const text = doc.slice(first.from, requests[requests.length - 1].to).trim();
  const lineStart = doc.lastIndexOf("\n", first.from - 1);
  const prevLine = lineStart <= 0 ? "" : doc.slice(doc.lastIndexOf("\n", lineStart - 1) + 1, lineStart);
  const comment = isCommentLine(prevLine)
    ? prevLine
        .trim()
        .replace(/^(#+|\/\/+)/, "")
        .trim()
    : "";
  const more = requests.length > 1 ? ` +${requests.length - 1}` : "";
  return { text, suggestedName: comment || `${first.method} ${first.path}${more}` };
}
