import { describe, expect, it } from "vitest";
import { EditorState, Text } from "@codemirror/state";
import { foldable } from "@codemirror/language";
import { consoleLanguage, bracketFolding, foldRangesAtDepth } from "./language";

function foldAt(doc: string, lineNo: number) {
  const state = EditorState.create({ doc, extensions: [consoleLanguage, bracketFolding] });
  const line = state.doc.line(lineNo);
  const range = foldable(state, line.from, line.to);
  return range ? doc.slice(range.from, range.to) : null;
}

describe("bracketFolding", () => {
  it("folds objects and arrays to their matching bracket", () => {
    const doc = 'GET _search\n{\n  "a": [\n    1,\n    2\n  ],\n  "b": "}"\n}';
    expect(foldAt(doc, 2)).toBe('\n  "a": [\n    1,\n    2\n  ],\n  "b": "}"\n');
    expect(foldAt(doc, 3)).toBe("\n    1,\n    2\n  ");
  });
  it("ignores quotes and brackets inside comment lines", () => {
    const doc = 'GET _search\n{\n  # don\'t "break {\n  "size": 1\n}';
    expect(foldAt(doc, 2)).toBe('\n  # don\'t "break {\n  "size": 1\n');
  });
  it("returns null for an unclosed bracket", () => {
    expect(foldAt('GET _search\n{\n  "a": 1', 2)).toBeNull();
  });
});

describe("foldRangesAtDepth", () => {
  const json =
    '{\n  "a": {\n    "b": [\n      1\n    ],\n    "c": {}\n  },\n  "d": [\n    {\n      "e": 2\n    }\n  ]\n}';
  const folded = (depth: number) => {
    const doc = Text.of(json.split("\n"));
    return foldRangesAtDepth(doc, depth).map((r) => json.slice(r.from, r.to).replace(/\s+/g, " ").trim());
  };

  it("folds the containers at one depth, skipping ones that fit on a line", () => {
    expect(folded(0)).toEqual(['"a": { "b": [ 1 ], "c": {} }, "d": [ { "e": 2 } ]']);
    expect(folded(1)).toEqual(['"b": [ 1 ], "c": {}', '{ "e": 2 }']);
    expect(folded(2)).toEqual(["1", '"e": 2']);
    expect(folded(3)).toEqual([]);
  });

  it("starts every response of a batch at depth 0", () => {
    const doc = '# GET /a [200 OK]\n{\n  "x": [\n    1\n  ]\n}\n\n# GET /b [200 OK]\n{\n  "y": [\n    2\n  ]\n}';
    expect(foldRangesAtDepth(Text.of(doc.split("\n")), 1).map((r) => doc.slice(r.from, r.to).trim())).toEqual([
      "1",
      "2",
    ]);
  });
});
