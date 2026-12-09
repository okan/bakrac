import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { closeBrackets, insertBracket } from "@codemirror/autocomplete";
import { consoleLanguage } from "./language";

function stateAt(docWithCursor: string) {
  const pos = docWithCursor.indexOf("|");
  const doc = docWithCursor.slice(0, pos) + docWithCursor.slice(pos + 1);
  return EditorState.create({ doc, selection: { anchor: pos }, extensions: [consoleLanguage, closeBrackets()] });
}

describe("closeBrackets with the console language", () => {
  it("auto-closes braces", () => {
    const st = stateAt("GET /x\n|");
    const tr = insertBracket(st, "{");
    expect(tr?.newDoc.toString()).toBe("GET /x\n{}");
  });
  it("auto-closes quotes inside a body", () => {
    const st = stateAt("GET /x\n{\n  |\n}");
    const tr = insertBracket(st, '"');
    expect(tr?.newDoc.toString()).toBe('GET /x\n{\n  ""\n}');
  });
  it("auto-closes quotes after a key", () => {
    const st = stateAt('GET /x\n{\n  "a": |\n}');
    const tr = insertBracket(st, '"');
    expect(tr?.newDoc.toString()).toBe('GET /x\n{\n  "a": ""\n}');
  });
});
