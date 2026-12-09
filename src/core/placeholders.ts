export const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const PLACEHOLDER_SOURCE = "\\$\\{([A-Za-z_][A-Za-z0-9_.-]*)\\}";

/** A fresh regex on every call: global and sticky regexes carry `lastIndex` state, so never share one. */
export function placeholderPattern(flags = "g"): RegExp {
  return new RegExp(PLACEHOLDER_SOURCE, flags);
}

export type VariableValues = ReadonlyMap<string, string>;

interface Substitution {
  result: string;
  /** Names used in the text that have no value; the request must not be sent. */
  missing: string[];
}

export function substitutePath(path: string, values: VariableValues): Substitution {
  const missing = new Set<string>();
  const result = path.replace(new RegExp(`(\\$?)${PLACEHOLDER_SOURCE}`, "g"), (m, escape: string, name: string) => {
    if (escape) return m.slice(1);
    const v = values.get(name);
    if (v === undefined) {
      missing.add(name);
      return m;
    }
    return v;
  });
  return { result, missing: [...missing] };
}

function asNonStringJson(value: string): string | null {
  const t = value.trim();
  if (!t) return null;
  try {
    const parsed = JSON.parse(t) as unknown;
    return typeof parsed === "string" ? null : t;
  } catch {
    return null;
  }
}

function followedByColon(text: string, from: number): boolean {
  for (let j = from; j < text.length; j++) {
    const c = text[j];
    if (c === " " || c === "\t" || c === "\r" || c === "\n") continue;
    return c === ":";
  }
  return false;
}

/**
 * Replaces `${name}` in a JSON or NDJSON body, respecting where it appears:
 * - a string value that is exactly `"${name}"`: numbers, booleans, objects
 *   and arrays are inserted as JSON (so `"size": "${size}"` becomes
 *   `"size": 10`), anything else becomes a properly escaped JSON string;
 * - object keys and placeholders inside longer strings: the value is
 *   JSON-escaped and stays a string;
 * - outside strings: the raw value.
 * `$${name}` sends the literal text `${name}`. Placeholders inside `//` and
 * block comments are left alone and never count as missing.
 */
export function substituteBody(body: string, values: VariableValues): Substitution {
  const missing = new Set<string>();
  const placeholder = placeholderPattern("y");
  const s: BodyWriter = { out: "", inString: false, escape: false, stringStart: -1 };
  let i = 0;
  while (i < body.length) {
    const comment = s.inString ? -1 : commentEnd(body, i);
    if (comment !== -1) {
      s.out += body.slice(i, comment);
      i = comment;
      continue;
    }
    const next = body[i] === "$" && !s.escape ? substituteAt(body, i, s, placeholder, values, missing) : -1;
    if (next !== -1) {
      i = next;
      continue;
    }
    copyChar(s, body[i]);
    i++;
  }
  return { result: s.out, missing: [...missing] };
}

interface BodyWriter {
  out: string;
  inString: boolean;
  escape: boolean;
  /** Index in `out` of the opening quote of the current string. */
  stringStart: number;
}

function commentEnd(body: string, i: number): number {
  if (body[i] !== "/") return -1;
  if (body[i + 1] === "/") {
    const newline = body.indexOf("\n", i);
    return newline === -1 ? body.length : newline;
  }
  if (body[i + 1] === "*") {
    const end = body.indexOf("*/", i + 2);
    return end === -1 ? body.length : end + 2;
  }
  return -1;
}

function substituteAt(
  body: string,
  i: number,
  s: BodyWriter,
  placeholder: RegExp,
  values: VariableValues,
  missing: Set<string>,
): number {
  // `$${name}` is the escape for a literal `${name}`.
  if (body[i + 1] === "$" && body[i + 2] === "{") {
    placeholder.lastIndex = i + 1;
    const literal = placeholder.exec(body);
    if (literal) {
      s.out += literal[0];
      return i + 1 + literal[0].length;
    }
  }
  if (body[i + 1] !== "{") return -1;
  placeholder.lastIndex = i;
  const m = placeholder.exec(body);
  if (!m) return -1;
  const end = i + m[0].length;
  const value = values.get(m[1]);
  if (value === undefined) {
    missing.add(m[1]);
    s.out += m[0];
    return end;
  }
  return writeValue(body, end, value, s);
}

function writeValue(body: string, end: number, value: string, s: BodyWriter): number {
  const wholeString = s.inString && s.stringStart === s.out.length - 1 && body[end] === '"';
  if (wholeString) {
    const json = followedByColon(body, end + 1) ? null : asNonStringJson(value);
    s.out = s.out.slice(0, -1) + (json ?? JSON.stringify(value));
    s.inString = false;
    return end + 1; // skip the closing quote
  }
  s.out += s.inString ? JSON.stringify(value).slice(1, -1) : value;
  return end;
}

function copyChar(s: BodyWriter, ch: string) {
  if (s.inString) {
    if (s.escape) s.escape = false;
    else if (ch === "\\") s.escape = true;
    else if (ch === '"' || ch === "\n") s.inString = false;
  } else if (ch === '"') {
    s.inString = true;
    s.stringStart = s.out.length;
  }
  s.out += ch;
}
