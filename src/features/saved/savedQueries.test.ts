import { describe, expect, it } from "vitest";
import { editorText, findByName, renameSavedQuery, requestLines, upsertSavedQuery } from "./savedQueries";
import type { SavedQuery } from "./types";

const query = (name: string, text = "GET /"): SavedQuery => ({ id: name, name, text, createdAt: 1, updatedAt: 1 });

describe("upsertSavedQuery", () => {
  it("adds new queries sorted by name", () => {
    const { list, replaced } = upsertSavedQuery([query("b"), query("d")], " c ", "GET /c", 5);
    expect(replaced).toBe(false);
    expect(list.map((q) => q.name)).toEqual(["b", "c", "d"]);
    expect(list[1]).toMatchObject({ text: "GET /c", createdAt: 5, updatedAt: 5 });
  });

  it("replaces a query with the same name, ignoring case", () => {
    const { list, replaced } = upsertSavedQuery([query("Orders", "GET /old")], "orders", "GET /new", 9);
    expect(replaced).toBe(true);
    expect(list).toEqual([{ id: "Orders", name: "orders", text: "GET /new", createdAt: 1, updatedAt: 9 }]);
  });
});

describe("saved query helpers", () => {
  it("renames and re-sorts", () => {
    const list = renameSavedQuery([query("a"), query("b")], "a", "z ", 3);
    expect(list.map((q) => [q.name, q.updatedAt])).toEqual([
      ["b", 1],
      ["z", 3],
    ]);
  });

  it("finds by name and lists request lines", () => {
    expect(findByName([query("Health")], "  health ")?.id).toBe("Health");
    // Turkish and English case pairs of I/ı/İ/i match; other accents still count.
    expect(findByName([query("İndeks listesi")], "indeks LİSTESİ")?.id).toBe("İndeks listesi");
    expect(findByName([query("IĞDIR")], "ığdır")?.id).toBe("IĞDIR");
    expect(findByName([query("INDEX")], "index")?.id).toBe("INDEX");
    expect(findByName([query("Résumé")], "resume")).toBeUndefined();
    expect(requestLines("PUT /a\n{}\n\nGET /a/_search")).toEqual([
      { method: "PUT", path: "/a" },
      { method: "GET", path: "/a/_search" },
    ]);
  });

  it("inserts the name as a comment above the requests", () => {
    expect(editorText(query("Health", "GET _cluster/health"))).toBe("# Health\nGET _cluster/health");
  });
});
