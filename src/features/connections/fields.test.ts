import { describe, expect, it } from "vitest";
import { fieldsFromFieldCaps, indexExprForPath } from "./fields";

describe("fieldsFromFieldCaps", () => {
  it("lists fields with types, drops metadata and unmapped entries", () => {
    const body = {
      indices: [".ds-logs-app-default-2026.01.01-000001", "orders"],
      fields: {
        _id: { _id: { type: "_id", metadata_field: true } },
        _tier: { keyword: { type: "keyword", metadata_field: true } },
        _routing: { _routing: { type: "_routing" } },
        message: { text: { type: "text", metadata_field: false } },
        "message.keyword": { keyword: { type: "keyword", metadata_field: false } },
        items: { nested: { type: "nested", metadata_field: false } },
        price: { float: { type: "float" }, unmapped: { type: "unmapped" } },
        ghost: { unmapped: { type: "unmapped" } },
      },
    };
    expect(fieldsFromFieldCaps(body)).toEqual([
      { name: "items", type: "nested" },
      { name: "message", type: "text" },
      { name: "message.keyword", type: "keyword" },
      { name: "price", type: "float" },
    ]);
  });
  it("tells whether a field can be aggregated in every index", () => {
    const body = {
      fields: {
        title: { text: { type: "text", aggregatable: false } },
        status: { keyword: { type: "keyword", aggregatable: true } },
        mixed: { keyword: { type: "keyword", aggregatable: true }, text: { type: "text", aggregatable: false } },
        old: { keyword: { type: "keyword" } },
      },
    };
    expect(Object.fromEntries(fieldsFromFieldCaps(body).map((f) => [f.name, f.aggregatable]))).toEqual({
      mixed: false,
      old: undefined,
      status: true,
      title: false,
    });
  });

  it("returns [] for malformed bodies", () => {
    expect(fieldsFromFieldCaps(null)).toEqual([]);
    expect(fieldsFromFieldCaps({ error: "x" })).toEqual([]);
  });
});

describe("indexExprForPath", () => {
  it("extracts the index expression", () => {
    expect(indexExprForPath("/products/_search")).toBe("products");
    expect(indexExprForPath("logs*,app-*/_search?size=1")).toBe("logs*,app-*");
    expect(indexExprForPath("/_search")).toBe("*");
    expect(indexExprForPath("_cat/indices")).toBe("*");
  });
});

describe("indexNamesFromCat", async () => {
  const { indexNamesFromCat } = await import("./fields");
  it("merges indices and aliases, sorted and unique", () => {
    const idx = JSON.stringify([{ index: "orders" }, { index: "app-logs" }, { index: "Zeta" }]);
    const al = JSON.stringify([{ alias: "logs" }, { alias: "orders" }]);
    expect(indexNamesFromCat(idx, al)).toEqual(["app-logs", "logs", "orders", "Zeta"]);
  });
  it("ignores missing or malformed bodies", () => {
    expect(indexNamesFromCat(null, "not json")).toEqual([]);
    expect(indexNamesFromCat(JSON.stringify({ error: "x" }), JSON.stringify([{ alias: 1 }]))).toEqual([]);
  });
});
