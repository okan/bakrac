/**
 * A strict JSON parser that keeps offsets. WebKit's JSON.parse does not say
 * where an error is, and the linter needs both error positions and the
 * positions of keys and values.
 */

export type JsonNode =
  | { kind: "object"; from: number; to: number; members: JsonMember[] }
  | { kind: "array"; from: number; to: number; items: JsonNode[] }
  | { kind: "string"; from: number; to: number; value: string }
  | { kind: "literal"; from: number; to: number };

interface JsonMember {
  key: string;
  /** Offsets of the key including its quotes. */
  keyFrom: number;
  keyTo: number;
  value: JsonNode;
}

interface JsonSyntaxError {
  from: number;
  to: number;
  message: string;
}

const MAX_DEPTH = 256;
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const ESCAPES = new Set(['"', "\\", "/", "b", "f", "n", "r", "t"]);
const HEX4 = /[0-9a-fA-F]{4}/y;

class Failure {
  constructor(
    readonly from: number,
    readonly to: number,
    readonly message: string,
  ) {}
}

export function parseJson(
  text: string,
  start = 0,
  end = text.length,
): { value: JsonNode } | { error: JsonSyntaxError } {
  const parser = new Parser(text, start, end);
  try {
    const value = parser.value(0);
    parser.skipSpace();
    if (parser.pos < end) parser.fail("Only one JSON value is allowed here", parser.pos, end);
    return { value };
  } catch (e) {
    if (e instanceof Failure) return { error: { from: e.from, to: e.to, message: e.message } };
    throw e;
  }
}

class Parser {
  pos: number;

  constructor(
    private readonly text: string,
    start: number,
    private readonly end: number,
  ) {
    this.pos = start;
  }

  fail(message: string, from = this.pos, to = Math.min(from + 1, this.end)): never {
    const at = Math.min(from, Math.max(0, this.end - 1));
    // Failure is an internal control-flow signal caught in parse(); it deliberately is not an Error.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw new Failure(at, Math.max(to, at), message);
  }

  private peek(offset = 0): string {
    return this.pos + offset < this.end ? this.text[this.pos + offset] : "";
  }

  skipSpace() {
    while (this.pos < this.end && " \t\n\r".includes(this.text[this.pos])) this.pos++;
  }

  value(depth: number): JsonNode {
    if (depth > MAX_DEPTH) this.fail("Nested too deeply");
    this.skipSpace();
    if (this.pos >= this.end) this.fail("Unexpected end of the body: a value is missing");
    const ch = this.peek();
    if (ch === "{") return this.object(depth);
    if (ch === "[") return this.array(depth);
    if (ch === '"') return this.string();
    if (ch === "-" || (ch >= "0" && ch <= "9")) return this.number();
    return this.literal();
  }

  private object(depth: number): JsonNode {
    const from = this.pos++;
    const members: JsonMember[] = [];
    this.skipSpace();
    if (this.peek() === "}") return { kind: "object", from, to: ++this.pos, members };
    for (;;) {
      this.skipSpace();
      if (this.peek() !== '"')
        this.fail(
          this.peek() === "'" ? "Property names need double quotes" : "Expected a property name in double quotes",
        );
      const key = this.string();
      this.skipSpace();
      if (this.peek() !== ":") this.fail(`Expected ':' after "${key.value}"`);
      this.pos++;
      members.push({ key: key.value, keyFrom: key.from, keyTo: key.to, value: this.value(depth + 1) });
      if (this.separator("}")) return { kind: "object", from, to: this.pos, members };
    }
  }

  private array(depth: number): JsonNode {
    const from = this.pos++;
    const items: JsonNode[] = [];
    this.skipSpace();
    if (this.peek() === "]") return { kind: "array", from, to: ++this.pos, items };
    for (;;) {
      items.push(this.value(depth + 1));
      if (this.separator("]")) return { kind: "array", from, to: this.pos, items };
    }
  }

  /** After a member or item: true at the closing bracket, false after a comma. */
  private separator(close: "}" | "]"): boolean {
    this.skipSpace();
    const ch = this.peek();
    if (ch === close) {
      this.pos++;
      return true;
    }
    if (ch !== ",") this.fail(this.pos >= this.end ? `Missing '${close}'` : `Expected ',' or '${close}'`);
    const comma = this.pos++;
    this.skipSpace();
    if (this.peek() === close) this.fail(`Trailing comma before '${close}'`, comma);
    return false;
  }

  private string(): Extract<JsonNode, { kind: "string" }> {
    const from = this.pos++;
    while (this.pos < this.end) {
      const ch = this.text[this.pos];
      if (ch === '"') {
        this.pos++;
        return { kind: "string", from, to: this.pos, value: JSON.parse(this.text.slice(from, this.pos)) as string };
      }
      if (ch === "\\") this.escape();
      else if (ch < " ") this.fail("Unterminated string", from, this.pos);
      else this.pos++;
    }
    return this.fail("Unterminated string", from, this.end);
  }

  private escape() {
    const next = this.peek(1);
    if (next === "u") {
      HEX4.lastIndex = this.pos + 2;
      if (!HEX4.test(this.text)) this.fail("Invalid \\u escape", this.pos, this.pos + 2);
      this.pos += 6;
    } else if (ESCAPES.has(next)) {
      this.pos += 2;
    } else {
      this.fail(`Invalid escape '\\${next}'`, this.pos, this.pos + 2);
    }
  }

  private number(): JsonNode {
    const from = this.pos;
    NUMBER.lastIndex = from;
    const m = NUMBER.exec(this.text);
    if (!m || from + m[0].length > this.end) this.fail("Invalid number");
    this.pos = from + m[0].length;
    return { kind: "literal", from, to: this.pos };
  }

  private literal(): JsonNode {
    const from = this.pos;
    for (const word of ["true", "false", "null"]) {
      if (this.text.startsWith(word, from) && from + word.length <= this.end) {
        this.pos += word.length;
        return { kind: "literal", from, to: this.pos };
      }
    }
    const ch = this.text[from];
    return this.fail(ch === "'" ? "Strings need double quotes" : `Unexpected character '${ch}'`);
  }
}
