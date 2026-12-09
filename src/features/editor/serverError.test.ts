import { describe, expect, it } from "vitest";
import { Text } from "@codemirror/state";
import { parseRequests } from "@/core/parser";
import { bodyRange, serverErrorLocation } from "./serverError";

const response = (error: unknown) => JSON.stringify({ error, status: 400 });

describe("serverErrorLocation", () => {
  it("reads line and column from the root cause", () => {
    const body = response({
      root_cause: [
        { type: "parsing_exception", reason: "[match] unknown token [START_ARRAY] after [query]", line: 3, col: 17 },
      ],
      type: "parsing_exception",
      reason: "outer",
      line: 1,
      col: 1,
    });
    expect(serverErrorLocation(body)).toEqual({
      line: 3,
      col: 17,
      message: "parsing_exception: [match] unknown token [START_ARRAY] after [query]",
    });
  });

  it("reads positions written into the reason", () => {
    const xcontent = response({
      type: "x_content_parse_exception",
      reason: "[4:9] [bool] failed to parse field [must]",
      caused_by: { type: "x", reason: "no position" },
    });
    expect(serverErrorLocation(xcontent)).toEqual({
      line: 4,
      col: 9,
      message: "x_content_parse_exception: [bool] failed to parse field [must]",
    });
    const json = response({
      type: "json_parse_exception",
      reason: "Unexpected character ('}' (code 125))\n at [Source: (byte[])\"…\"; line: 5, column: 3]",
    });
    expect(serverErrorLocation(json)).toMatchObject({ line: 5, col: 3 });
  });

  it("returns null without a position or for other bodies", () => {
    expect(
      serverErrorLocation(response({ type: "index_not_found_exception", reason: "no such index [x]" })),
    ).toBeNull();
    expect(serverErrorLocation("not json")).toBeNull();
    expect(serverErrorLocation('{"acknowledged":true}')).toBeNull();
  });
});

describe("bodyRange", () => {
  it("counts lines of the sent body, without comment lines, from the first non-blank character", () => {
    const text = 'GET /a/_search\n  {\n  # note\n    "query": {\n      "match": []\n    }\n  }';
    const doc = Text.of(text.split("\n"));
    const [r] = parseRequests(text);
    const at = (line: number, col: number) => {
      const range = bodyRange(doc, r, line, col);
      return range && text.slice(range.from, range.to);
    };
    // Sent body: line 1 "{", 2 "    \"query\": {", 3 "      \"match\": []" (indentation kept after line 1).
    expect(at(1, 1)).toBe("{");
    expect(at(2, 5)).toBe('"query"');
    expect(at(3, 16)).toBe("[");
    expect(at(3, 99)).toBe("]");
    expect(at(9, 1)).toBeNull();
  });
});
