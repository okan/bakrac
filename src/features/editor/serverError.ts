import type { Text } from "@codemirror/state";
import { isCommentLine, type ParsedRequest } from "@/core/parser";

/** Line and column are 1-based, in the body as it was sent. */
export interface ServerErrorLocation {
  line: number;
  col: number;
  message: string;
}

interface ErrorCause {
  type?: string;
  reason?: string;
  line?: number;
  col?: number;
  root_cause?: ErrorCause[];
  caused_by?: ErrorCause;
}

/** `[3:17] [bool] failed to parse…` */
const REASON_PREFIX = /^\[(\d+):(\d+)\]\s*/;
/** `…at [Source: …; line: 4, column: 3]` from the JSON parser. */
const SOURCE_POSITION = /line: (\d+), column: (\d+)/;

export function serverErrorLocation(responseBody: string): ServerErrorLocation | null {
  let error: ErrorCause | undefined;
  try {
    error = (JSON.parse(responseBody) as { error?: ErrorCause }).error;
  } catch {
    return null;
  }
  if (!error || typeof error !== "object") return null;
  for (const cause of [...(error.root_cause ?? []), ...causeChain(error).reverse()]) {
    const location = locate(cause);
    if (location) return location;
  }
  return null;
}

/** The error followed by its `caused_by` chain, outermost first. */
function causeChain(error: ErrorCause): ErrorCause[] {
  const chain: ErrorCause[] = [];
  for (let c: ErrorCause | undefined = error; c && chain.length < 20; c = c.caused_by) chain.push(c);
  return chain;
}

function locate(cause: ErrorCause): ServerErrorLocation | null {
  const reason = cause.reason ?? "";
  const message = cause.type ? `${cause.type}: ${reason.replace(REASON_PREFIX, "")}` : reason;
  if (typeof cause.line === "number" && typeof cause.col === "number")
    return { line: cause.line, col: cause.col, message };
  const m = REASON_PREFIX.exec(reason) ?? SOURCE_POSITION.exec(reason);
  return m ? { line: Number(m[1]), col: Number(m[2]), message } : null;
}

/**
 * The sent body has comment lines removed and starts at the first non-blank character, so lines
 * are counted without comments and line 1 starts at `bodyFrom`. Columns can be off after a
 * variable on the same line was replaced.
 */
export function bodyRange(doc: Text, r: ParsedRequest, line: number, col: number): { from: number; to: number } | null {
  if (!r.body || line < 1 || col < 1) return null;
  let seen = 0;
  const last = doc.lineAt(r.bodyTo).number;
  for (let n = doc.lineAt(r.bodyFrom).number; n <= last; n++) {
    const l = doc.line(n);
    if (isCommentLine(l.text)) continue;
    seen++;
    if (seen < line) continue;
    const start = seen === 1 ? r.bodyFrom : l.from;
    return tokenRange(doc.sliceString(l.from, l.to), l.from, Math.min(start + col - 1, l.to));
  }
  return null;
}

function tokenRange(lineText: string, lineFrom: number, at: number): { from: number; to: number } {
  let i = at - lineFrom;
  if (i >= lineText.length) i = Math.max(0, lineText.length - 1);
  let end = i + 1;
  if (lineText[i] === '"') {
    const close = lineText.indexOf('"', i + 1);
    end = close === -1 ? lineText.length : close + 1;
  } else {
    while (end < lineText.length && /[\w.-]/.test(lineText[end])) end++;
  }
  return { from: lineFrom + i, to: lineFrom + Math.max(end, i + 1) };
}
