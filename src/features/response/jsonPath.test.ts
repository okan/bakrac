import { describe, expect, it } from "vitest";
import { formatPath, jsonPathAt } from "./jsonPath";

/** Path at the `|` marker. */
const at = (textWithCursor: string) => {
  const pos = textWithCursor.indexOf("|");
  return jsonPathAt(textWithCursor.slice(0, pos) + textWithCursor.slice(pos + 1), pos);
};

const response = (cursorLine: string) =>
  [
    "{",
    '  "took": 4,',
    '  "hits": {',
    '    "hits": [',
    "      {",
    '        "_source": {',
    '          "msg": "a \\"{[\\" b",',
    '          "title.keyword": "x"',
    "        }",
    "      },",
    "      {",
    cursorLine,
    "      }",
    "    ]",
    "  }",
    "}",
  ].join("\n");

describe("jsonPathAt", () => {
  it("names the value under the cursor", () => {
    expect(at(response('        "_source": { "price": 1|3 }'))).toBe("hits.hits[1]._source.price");
    expect(at(response('        "_source": { "pri|ce": 13 }'))).toBe("hits.hits[1]._source.price");
    expect(at(response('        "_source": |{ "price": 13 }'))).toBe("hits.hits[1]._source");
  });

  it("uses the key that starts at the cursor or after the indentation", () => {
    expect(at(response('  |      "_source": {}'))).toBe("hits.hits[1]._source");
    expect(at('{\n  |"took": 4\n}')).toBe("took");
  });

  it("is not confused by brackets and quotes inside strings", () => {
    expect(at(response('        "_source": { "price": 13 }').replace('"x"', '"|x"'))).toBe(
      'hits.hits[0]._source["title.keyword"]',
    );
  });

  it("returns the top level as an empty path", () => {
    expect(at('|{\n  "took": 4\n}')).toBe("");
    expect(at('[\n  {\n    "a": |1\n  }\n]')).toBe("[0].a");
  });

  it("starts each response of a batch at its own header", () => {
    const batch = '# GET /a [200 OK]\n{\n  "x": 1\n}\n\n# GET /b [200 OK]\n{\n  "y": [\n    5,\n    |6\n  ]\n}';
    expect(at(batch)).toBe("y[1]");
    expect(at("# GET /a [|200 OK]\n{}")).toBeNull();
  });

  it("returns null outside JSON", () => {
    expect(at("green open orders |1 0")).toBeNull();
    expect(at("Error: Could not |connect")).toBeNull();
  });
});

describe("formatPath", () => {
  it("uses dots for plain keys and brackets for indices and other keys", () => {
    expect(formatPath(["aggregations", "by-day", "buckets", 0, "key_as_string"])).toBe(
      "aggregations.by-day.buckets[0].key_as_string",
    );
    expect(formatPath([0, "a b", "c.d", "_source"])).toBe('[0]["a b"]["c.d"]._source');
  });
});
