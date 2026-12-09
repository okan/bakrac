import { StreamLanguage, foldService, type StringStream } from "@codemirror/language";
import { isMethodLine } from "./parser";
import type { EditorState, Text } from "@codemirror/state";

interface State {
  inBlockComment: boolean;
  lineIsMethod: boolean;
  methodDone: boolean;
  depth: number;
}

const METHOD_WORD = /^(GET|POST|PUT|DELETE|HEAD|PATCH)\b/i;

function blockCommentToken(stream: StringStream, state: State) {
  if (stream.match(/^.*?\*\//)) state.inBlockComment = false;
  else stream.skipToEnd();
  return "comment";
}

function startLine(stream: StringStream, state: State, allowRequests: boolean) {
  state.lineIsMethod = allowRequests && isMethodLine(stream.string);
  state.methodDone = false;
  if (state.lineIsMethod) state.depth = 0;
}

function methodLineToken(stream: StringStream, state: State) {
  if (state.methodDone) {
    stream.skipToEnd();
    return "url";
  }
  stream.match(METHOD_WORD);
  state.methodDone = true;
  return "keyword";
}

function commentToken(stream: StringStream, state: State): string | null {
  const firstOnLine = stream.string.length - stream.string.trimStart().length === stream.pos;
  if ((stream.peek() === "#" && firstOnLine) || stream.match("//")) {
    stream.skipToEnd();
    return "comment";
  }
  if (stream.match("/*")) {
    state.inBlockComment = true;
    return "comment";
  }
  return null;
}

function jsonToken(stream: StringStream, state: State): string | null {
  if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) {
    return stream.match(/^\s*:/, false) ? "propertyName" : "string";
  }
  if (stream.match(/^-?\d+(\.\d+)?([eE][+-]?\d+)?/)) return "number";
  if (stream.match(/^(true|false)\b/)) return "bool";
  if (stream.match(/^null\b/)) return "null";
  if (stream.match(/^[{[]/)) {
    state.depth++;
    return "bracket";
  }
  if (stream.match(/^[}\]]/)) {
    state.depth = Math.max(0, state.depth - 1);
    return "bracket";
  }
  if (stream.match(/^[:,]/)) return "punctuation";
  stream.next();
  return null;
}

/** `allowRequests=false` yields a plain JSON tokenizer with `#` comment lines, used by the output panel. */
function makeParser(allowRequests: boolean) {
  return {
    name: allowRequests ? "es-console" : "es-output",
    startState: (): State => ({
      inBlockComment: false,
      lineIsMethod: false,
      methodDone: false,
      depth: 0,
    }),
    token(stream: StringStream, state: State): string | null {
      if (state.inBlockComment) return blockCommentToken(stream, state);
      if (stream.sol()) startLine(stream, state, allowRequests);
      if (stream.eatSpace()) return null;
      if (state.lineIsMethod) return methodLineToken(stream, state);
      return commentToken(stream, state) ?? jsonToken(stream, state);
    },
    indent(state: State, textAfter: string, cx: { unit: number }) {
      const closes = /^\s*[}\]]/.test(textAfter) ? 1 : 0;
      return Math.max(0, state.depth - closes) * cx.unit;
    },
    languageData: {
      commentTokens: { line: "//", block: { open: "/*", close: "*/" } },
      closeBrackets: { brackets: ["(", "[", "{", '"'] },
    },
  };
}

export const consoleLanguage = StreamLanguage.define(makeParser(true));
export const outputLanguage = StreamLanguage.define(makeParser(false));

/**
 * Matching bracket pairs for a document, computed in one pass and cached per
 * immutable document so folding stays linear even for multi-megabyte
 * responses. Strings never span lines in JSON, so string state resets at each
 * newline; `#` and `//` line comments are skipped.
 */
const bracketPairCache = new WeakMap<Text, Map<number, number>>();

function bracketPairs(doc: Text): Map<number, number> {
  const cached = bracketPairCache.get(doc);
  if (cached) return cached;
  const pairs = new Map<number, number>();
  const stack: Array<{ ch: string; pos: number }> = [];
  const scan: ScanState = { inString: false, escape: false, lineComment: false, atLineStart: true };
  let pos = 0;
  for (const chunk of doc.iter()) {
    for (let i = 0; i < chunk.length; i++, pos++) {
      const ch = chunk[i];
      if (!isStructural(scan, ch, chunk[i + 1])) continue;
      if (ch === "{" || ch === "[") stack.push({ ch, pos });
      else if (ch === "}" || ch === "]") closeBracket(stack, pairs, ch, pos);
    }
  }
  bracketPairCache.set(doc, pairs);
  return pairs;
}

interface ScanState {
  inString: boolean;
  escape: boolean;
  lineComment: boolean;
  atLineStart: boolean;
}

/** Advances the scan past `ch`; true when `ch` is outside strings and comments. */
function isStructural(s: ScanState, ch: string, next: string | undefined): boolean {
  if (ch === "\n") {
    Object.assign(s, { inString: false, escape: false, lineComment: false, atLineStart: true });
    return false;
  }
  if (s.lineComment) return false;
  if (s.inString) {
    if (s.escape) s.escape = false;
    else if (ch === "\\") s.escape = true;
    else if (ch === '"') s.inString = false;
    return false;
  }
  if (s.atLineStart && (ch === " " || ch === "\t")) return false;
  const wasLineStart = s.atLineStart;
  s.atLineStart = false;
  if ((ch === "#" && wasLineStart) || (ch === "/" && next === "/")) s.lineComment = true;
  else if (ch === '"') s.inString = true;
  else return true;
  return false;
}

function closeBracket(stack: Array<{ ch: string; pos: number }>, pairs: Map<number, number>, ch: string, pos: number) {
  const want = ch === "}" ? "{" : "[";
  while (stack.length && stack[stack.length - 1].ch !== want) stack.pop();
  const open = stack.pop();
  if (open) pairs.set(open.pos, pos);
}

/**
 * The fold ranges of the containers at `depth` (0 is the top level of a JSON
 * value), matching the ranges of the fold gutter.
 */
export function foldRangesAtDepth(doc: Text, depth: number): Array<{ from: number; to: number }> {
  const pairs = [...bracketPairs(doc)].sort((a, b) => a[0] - b[0]);
  /** Closing positions of the containers around the current one. */
  const enclosing: number[] = [];
  const ranges: Array<{ from: number; to: number }> = [];
  for (const [open, close] of pairs) {
    while (enclosing.length && enclosing[enclosing.length - 1] < open) enclosing.pop();
    const lineEnd = doc.lineAt(open).to;
    if (enclosing.length === depth && close > lineEnd) ranges.push({ from: lineEnd, to: close });
    enclosing.push(close);
  }
  return ranges;
}

export const bracketFolding = foldService.of((state: EditorState, lineStart, lineEnd) => {
  const lineText = state.doc.sliceString(lineStart, lineEnd);
  const comment = lineText.indexOf("//");
  const stripped = (comment === -1 ? lineText : lineText.slice(0, comment)).trimEnd();
  const last = stripped[stripped.length - 1];
  if (last !== "{" && last !== "[") return null;
  const openPos = lineStart + stripped.length - 1;
  const closePos = bracketPairs(state.doc).get(openPos);
  if (closePos === undefined || closePos <= lineEnd) return null;
  return { from: lineEnd, to: closePos };
});
