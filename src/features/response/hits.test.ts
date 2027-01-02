import { describe, expect, it } from "vitest";
import { parseJsonValue } from "@/core/jsonValue";
import { hitColumns, hitRows, searchHits } from "./hits";

describe("search hits", () => {
  it("distinguishes empty results from non-search responses", () => {
    expect(searchHits({ hits: { hits: [] } })).toEqual([]);
    expect(searchHits({ count: 3 })).toBeUndefined();
    expect(searchHits({ hits: {} })).toBeUndefined();
    expect(searchHits(null)).toBeUndefined();
  });

  it("reads metadata and source fields in a consistent order across pages", () => {
    const hits = [
      { _index: "orders", _id: "1", _score: 1.2, _source: { price: 12, tags: ["a"] } },
      ...Array.from({ length: 99 }, () => ({})),
      { _index: "orders", _id: "2", _score: null, _source: { price: 9, title: "Tea" } },
    ];
    const { columns, limited } = hitColumns(hits);
    expect(columns).toEqual(["_index", "_id", "_score", "price", "tags", "title"]);
    expect(limited).toBe(false);
    expect(hitRows(hits, columns, 0)[0].cells).toEqual(["orders", "1", "1.2", "12", '["a"]', ""]);
    expect(hitRows(hits, columns, 100)[0].cells).toEqual(["orders", "2", "", "9", "", "Tea"]);
  });

  it("bounds cell previews without changing the full document", () => {
    const text = "a".repeat(5000);
    const hits = [{ _source: { text, nested: { text } } }];
    const [row] = hitRows(hits, hitColumns(hits).columns, 0);
    for (const cell of row.cells.slice(3)) {
      expect(cell.length).toBeLessThanOrEqual(256);
      expect(cell.endsWith("…")).toBe(true);
    }
    expect(row.document).toBe(hits[0]);
    expect(hits[0]._source.nested.text).toBe(text);
  });

  it("shows unsafe integers with their original digits", () => {
    const hits = [parseJsonValue('{"_id":"1","_source":{"id":9223372036854775807}}')!.value];
    const { columns } = hitColumns(hits);
    expect(hitRows(hits, columns, 0)[0].cells).toContain("9223372036854775807");
  });

  it("only formats visible cells and ignores duplicate metadata names", () => {
    const hits = Array.from({ length: 101 }, (_, i) => ({
      _id: String(i),
      _source: { _id: "duplicate", title: "item" },
    }));
    Object.defineProperty(hits[100]._source, "title", {
      get() {
        throw new Error("read a cell on the next page");
      },
    });
    const { columns } = hitColumns(hits);
    expect(columns).toEqual(["_index", "_id", "_score", "title"]);
    expect(hitRows(hits, columns, 0)).toHaveLength(100);
  });
});
