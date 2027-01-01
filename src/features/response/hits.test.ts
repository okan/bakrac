import { describe, expect, it } from "vitest";
import { hitsTableFromBody } from "./hits";

describe("hitsTableFromBody", () => {
  it("reads hits and source fields", () => {
    const table = hitsTableFromBody(
      JSON.stringify({
        hits: {
          hits: [
            { _index: "orders", _id: "1", _score: 1.2, _source: { price: 12, tags: ["a"] } },
            { _index: "orders", _id: "2", _score: 0.4, _source: { price: 9, title: "Tea" } },
          ],
        },
      }),
    );
    expect(table?.columns).toEqual(["_index", "_id", "_score", "price", "tags", "title"]);
    expect(table?.rows[0]).toMatchObject({
      index: "orders",
      id: "1",
      score: "1.2",
      cells: { price: "12", tags: '["a"]' },
    });
    expect(table?.rows[1].cells.title).toBe("Tea");
  });

  it("returns null when the body is not a hits response", () => {
    expect(hitsTableFromBody('{"count":3}')).toBeNull();
    expect(hitsTableFromBody("not json")).toBeNull();
    expect(hitsTableFromBody('{"hits":{}}')).toBeNull();
  });
});
