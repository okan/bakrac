import { describe, expect, it } from "vitest";
import { parseJson, type JsonNode } from "./json";

const error = (text: string) => {
  const r = parseJson(text);
  return "error" in r ? { ...r.error, at: text.slice(r.error.from, r.error.to) } : null;
};

describe("parseJson", () => {
  it("keeps offsets of keys and values", () => {
    const text = '{ "query": { "term": { "status": "shipped" } }, "size": [1, -2.5e3, true, null] }';
    const r = parseJson(text);
    if (!("value" in r)) throw new Error("expected a value");
    const root = r.value as Extract<JsonNode, { kind: "object" }>;
    expect(root.members.map((m) => text.slice(m.keyFrom, m.keyTo))).toEqual(['"query"', '"size"']);
    const term = (root.members[0].value as Extract<JsonNode, { kind: "object" }>).members[0];
    const status = (term.value as Extract<JsonNode, { kind: "object" }>).members[0];
    expect(status.key).toBe("status");
    expect(text.slice(status.value.from, status.value.to)).toBe('"shipped"');
    expect((root.members[1].value as Extract<JsonNode, { kind: "array" }>).items).toHaveLength(4);
  });

  it("unescapes strings", () => {
    const r = parseJson('"a\\"b\\u00e9\\n"');
    expect("value" in r && r.value.kind === "string" && r.value.value).toBe('a"bé\n');
  });

  it("points at common mistakes", () => {
    expect(error('{ "a": 1, }')).toMatchObject({ message: "Trailing comma before '}'", at: "," });
    expect(error("[1, 2,]")).toMatchObject({ message: "Trailing comma before ']'", at: "," });
    expect(error('{ "a": 1 "b": 2 }')).toMatchObject({ message: "Expected ',' or '}'", at: '"' });
    expect(error("{ a: 1 }")).toMatchObject({ message: "Expected a property name in double quotes", at: "a" });
    expect(error("{ 'a': 1 }")).toMatchObject({ message: "Property names need double quotes" });
    expect(error("{ \"a\": 'x' }")).toMatchObject({ message: "Strings need double quotes" });
    expect(error('{ "a" 1 }')).toMatchObject({ message: `Expected ':' after "a"`, at: "1" });
    expect(error('{ "a": }')).toMatchObject({ message: "Unexpected character '}'" });
    expect(error('{ "a": 1')).toMatchObject({ message: "Missing '}'" });
    expect(error('{ "a": "x\n" }')).toMatchObject({ message: "Unterminated string" });
    expect(error('"\\x"')).toMatchObject({ message: "Invalid escape '\\x'" });
    expect(error("{} {}")).toMatchObject({ message: "Only one JSON value is allowed here", at: "{}" });
    expect(error("")).toMatchObject({ message: "Unexpected end of the body: a value is missing" });
    expect(error("[".repeat(300))).toMatchObject({ message: "Nested too deeply" });
  });

  it("parses only the given range", () => {
    const text = '{"a":1}\n{"b":\n';
    expect("value" in parseJson(text, 0, 7)).toBe(true);
    const r = parseJson(text, 8, 13);
    expect("error" in r && r.error).toMatchObject({ message: "Unexpected end of the body: a value is missing" });
  });
});
