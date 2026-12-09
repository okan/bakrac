/**
 * The JSON path of the value at a position in the output panel, e.g.
 * `hits.hits[3]._source.price`. Scans from the start of the response block
 * to the position, so it works on any formatting and on truncated output.
 */

type Segment = string | number;

interface Frame {
  kind: "object" | "array";
  /** Key of the member being read; null between members. */
  key: string | null;
  index: number;
}

const PLAIN_KEY = /^[A-Za-z_$@][\w$@-]*$/;

/** The path at `pos`, "" for the top level, or null outside JSON (headers, errors, `_cat` text). */
export function jsonPathAt(text: string, pos: number): string | null {
  const start = blockStart(text, pos);
  if (start === null) return null;
  const frames = framesAt(text, start, pos);
  return frames && formatPath(frames.flatMap(segmentOf));
}

function blockStart(text: string, pos: number): number | null {
  const lineStart = text.lastIndexOf("\n", pos - 1) + 1;
  if (text.startsWith("#", lineStart)) return null;
  const header = text.lastIndexOf("\n#", pos - 1);
  let start = header === -1 ? (text.startsWith("#") ? text.indexOf("\n") + 1 : 0) : text.indexOf("\n", header + 1) + 1;
  while (start < pos && /\s/.test(text[start])) start++;
  return text[start] === "{" || text[start] === "[" ? start : null;
}

function framesAt(text: string, start: number, pos: number): Frame[] | null {
  const frames: Frame[] = [];
  let i = start;
  while (i < pos) {
    if (text[i] === '"') {
      const end = stringEnd(text, i);
      if (end > pos) return framesInString(text, i, end, frames);
      recordKey(text, i, end, frames);
      i = end;
    } else {
      if (!step(frames, text[i])) return null;
      i++;
    }
  }
  return withKeyAhead(text, pos, frames);
}

function framesInString(text: string, from: number, end: number, frames: Frame[]): Frame[] {
  const top = frames[frames.length - 1];
  if (top?.kind !== "object" || top.key !== null) return frames;
  return [...frames.slice(0, -1), { ...top, key: unquote(text.slice(from, end)) }];
}

function recordKey(text: string, from: number, end: number, frames: Frame[]) {
  const top = frames[frames.length - 1];
  if (top?.kind === "object" && top.key === null && followedByColon(text, end))
    top.key = unquote(text.slice(from, end));
}

/** False on a closing bracket without an opener. */
function step(frames: Frame[], ch: string): boolean {
  const top = frames[frames.length - 1];
  if (ch === "{" || ch === "[") frames.push({ kind: ch === "{" ? "object" : "array", key: null, index: 0 });
  else if (ch === "}" || ch === "]") return frames.pop() !== undefined;
  else if (ch === "," && top?.kind === "object") top.key = null;
  else if (ch === "," && top) top.index++;
  return true;
}

/** At the indentation or opening quote of a key, the path is that key's, not its object's. */
function withKeyAhead(text: string, pos: number, frames: Frame[]): Frame[] {
  const top = frames[frames.length - 1];
  if (top?.kind !== "object" || top.key !== null) return frames;
  let j = pos;
  while (j < text.length && (text[j] === " " || text[j] === "\t")) j++;
  if (text[j] !== '"') return frames;
  const end = stringEnd(text, j);
  return followedByColon(text, end) ? [...frames.slice(0, -1), { ...top, key: unquote(text.slice(j, end)) }] : frames;
}

/** An unclosed string ends at the line end. */
function stringEnd(text: string, i: number): number {
  let j = i + 1;
  while (j < text.length && text[j] !== '"' && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
  return text[j] === '"' ? j + 1 : j;
}

function unquote(raw: string): string {
  try {
    return JSON.parse(raw) as string;
  } catch {
    return raw.replace(/^"|"$/g, "");
  }
}

function followedByColon(text: string, from: number): boolean {
  let j = from;
  while (j < text.length && (text[j] === " " || text[j] === "\t")) j++;
  return text[j] === ":";
}

function segmentOf(frame: Frame): Segment[] {
  if (frame.kind === "array") return [frame.index];
  return frame.key === null ? [] : [frame.key];
}

/** `a.b[2]["c.d"]`: dots for plain keys, brackets for indices and for keys with dots or other characters. */
export function formatPath(segments: Segment[]): string {
  return segments
    .map((s, i) => {
      if (typeof s === "number") return `[${s}]`;
      if (!PLAIN_KEY.test(s)) return `[${JSON.stringify(s)}]`;
      return i === 0 ? s : `.${s}`;
    })
    .join("");
}
