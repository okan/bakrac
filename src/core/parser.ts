export interface ParsedRequest {
  method: string;
  path: string;
  body: string;
  /** Document offsets of the whole request (method line through end of body). */
  from: number;
  to: number;
  /** Offsets of the body only (equal to `to` when there is no body). */
  bodyFrom: number;
  bodyTo: number;
  /** 1-based line of the method line. */
  line: number;
  /** True when comment lines sit inside the body range (they are stripped from `body`). */
  bodyHasComments: boolean;
}

export const METHODS = ["GET", "POST", "PUT", "DELETE", "HEAD", "PATCH"];

const isLetter = (c: string) => (c >= "A" && c <= "Z") || (c >= "a" && c <= "z");
const isWordChar = (c: string) => isLetter(c) || (c >= "0" && c <= "9") || c === "_";
const isSpace = (c: string) => c === " " || c === "\t" || c === "\r" || c === "\n" || c === "\f" || c === "\v";

/** Hand-written instead of a regex so matching stays linear on long lines. */
export function matchMethodLine(line: string): { method: string; path: string } | null {
  const t = line.trim();
  let i = 0;
  while (i < t.length && isLetter(t[i])) i++;
  const method = t.slice(0, i).toUpperCase();
  if (!METHODS.includes(method)) return null;
  if (i < t.length && isWordChar(t[i])) return null; // e.g. "GETS"
  const path = t.slice(i).trimStart();
  for (const c of path) if (isSpace(c)) return null;
  return { method, path };
}

export function isMethodLine(text: string) {
  return matchMethodLine(text) !== null;
}

export function isCommentLine(text: string) {
  const t = text.trim();
  return t.startsWith("#") || t.startsWith("//");
}

export function parseRequests(doc: string): ParsedRequest[] {
  const lines = doc.split("\n");
  const requests: ParsedRequest[] = [];
  let offset = 0;
  let current: ParsedRequest | null = null;
  let bodyLines: string[] = [];
  let lastContentEnd = 0; // offset just after the last non-blank body line
  let commentSinceContent = false; // a comment line followed the last body line

  const finish = () => {
    if (!current) return;
    requests.push(withBody(current, bodyLines, lastContentEnd));
    current = null;
    bodyLines = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineStart = offset;
    const lineEnd = offset + line.length;
    offset = lineEnd + 1;

    const m = matchMethodLine(line);
    if (m) {
      finish();
      current = {
        method: m.method,
        path: m.path,
        body: "",
        from: lineStart + (line.length - line.trimStart().length),
        to: lineEnd,
        bodyFrom: lineEnd + 1,
        bodyTo: lineEnd + 1,
        line: i + 1,
        bodyHasComments: false,
      };
      lastContentEnd = lineEnd;
      commentSinceContent = false;
      continue;
    }
    if (!current) continue;
    if (isCommentLine(line)) {
      commentSinceContent ||= bodyLines.length > 0;
      continue;
    }
    if (line.trim() === "") {
      bodyLines.push("");
      continue;
    }
    if (bodyLines.length === 0) {
      current.bodyFrom = lineStart + (line.length - line.trimStart().length);
    }
    current.bodyHasComments ||= commentSinceContent;
    commentSinceContent = false;
    bodyLines.push(line);
    lastContentEnd = lineEnd - (line.length - line.trimEnd().length);
  }
  finish();
  return requests;
}

function withBody(request: ParsedRequest, bodyLines: string[], lastContentEnd: number): ParsedRequest {
  const body = bodyLines.join("\n").trim();
  request.body = body;
  if (body) {
    request.bodyTo = lastContentEnd;
    request.to = lastContentEnd;
  } else {
    request.bodyFrom = request.to;
    request.bodyTo = request.to;
  }
  return request;
}

export function requestAtPos(requests: ParsedRequest[], pos: number) {
  for (let i = 0; i < requests.length; i++) {
    const r = requests[i];
    const next = requests[i + 1];
    const limit = next ? next.from : Number.POSITIVE_INFINITY;
    if (pos >= r.from && pos < limit) return r;
  }
  return null;
}

export function requestsInRange(requests: ParsedRequest[], from: number, to: number) {
  if (from === to) {
    const r = requestAtPos(requests, from);
    return r ? [r] : [];
  }
  const hits = requests.filter((r) => r.from < to && r.to >= from);
  if (hits.length) return hits;
  const r = requestAtPos(requests, from);
  return r ? [r] : [];
}
