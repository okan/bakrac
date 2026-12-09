import { describe, expect, it } from "vitest";
import { requestInsertion } from "./insert";

/** Inserts `text` at `at` in `doc` the way the editor does; returns the new doc with `|` at the cursor. */
function insertAt(doc: string, at: number, text: string) {
  const { insert, cursor } = requestInsertion(text, doc.slice(Math.max(0, at - 1), at), doc.slice(at, at + 2));
  const next = doc.slice(0, at) + insert + doc.slice(at);
  const pos = at + cursor;
  return next.slice(0, pos) + "|" + next.slice(pos);
}

describe("requestInsertion", () => {
  it("keeps a blank line before a request that directly follows", () => {
    expect(insertAt("GET /a\nGET /b", 6, "GET /x")).toBe("GET /a\n\n|GET /x\n\nGET /b");
  });

  it("does not detach a comment that belongs to the previous request", () => {
    expect(insertAt("GET /a\n# about a\n\nGET /b", 6, "GET /x")).toBe("GET /a\n\n|GET /x\n\n# about a\n\nGET /b");
  });

  it("reuses an existing blank line and the final newline", () => {
    expect(insertAt("GET /a\n\nGET /b", 6, "GET /x")).toBe("GET /a\n\n|GET /x\n\nGET /b");
    expect(insertAt("GET /a\n", 6, "GET /x")).toBe("GET /a\n\n|GET /x\n");
  });

  it("appends at the end and at the start of the document", () => {
    expect(insertAt("GET /a", 6, "GET /x")).toBe("GET /a\n\n|GET /x\n");
    expect(insertAt("GET /a\n", 7, "GET /x")).toBe("GET /a\n\n|GET /x\n");
    expect(insertAt("", 0, "GET /x")).toBe("|GET /x\n");
  });

  it("puts the cursor on the first request after leading comments", () => {
    expect(insertAt("GET /a", 6, "# Saved name\nGET /x")).toBe("GET /a\n\n# Saved name\n|GET /x\n");
  });
});
