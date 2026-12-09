import { describe, expect, it } from "vitest";
import { isNdjsonPath, isWriteRequest } from "./endpoints";

describe("isNdjsonPath", () => {
  it("matches bulk and msearch by path segment", () => {
    expect(isNdjsonPath("_bulk")).toBe(true);
    expect(isNdjsonPath("/orders/_bulk?refresh=true")).toBe(true);
    expect(isNdjsonPath("/_msearch/template")).toBe(true);
    expect(isNdjsonPath("/_monitoring/bulk")).toBe(true);
  });
  it("does not match index names that merely contain the word", () => {
    expect(isNdjsonPath("/my_bulk_data/_search")).toBe(false);
    expect(isNdjsonPath("/_search")).toBe(false);
  });
});

describe("isWriteRequest", () => {
  it("treats reads as safe, including POST searches", () => {
    expect(isWriteRequest("GET", "/orders/_search")).toBe(false);
    expect(isWriteRequest("POST", "/orders/_search")).toBe(false);
    expect(isWriteRequest("POST", "/_sql?format=txt")).toBe(false);
    expect(isWriteRequest("POST", "/orders/_count")).toBe(false);
  });
  it("treats writes as changes", () => {
    expect(isWriteRequest("PUT", "/orders")).toBe(true);
    expect(isWriteRequest("DELETE", "/orders")).toBe(true);
    expect(isWriteRequest("POST", "/_reindex")).toBe(true);
    expect(isWriteRequest("POST", "/orders/_doc")).toBe(true);
    expect(isWriteRequest("POST", "/_aliases")).toBe(true);
  });
});

describe("irreversibleReason", () => {
  it("flags deletes and by-query rewrites from the path", async () => {
    const { irreversibleReason } = await import("./endpoints");
    expect(irreversibleReason("DELETE", "/orders")).toBe("deletes data");
    expect(irreversibleReason("delete", "/logs-*")).toBe("deletes data");
    expect(irreversibleReason("POST", "/orders/_delete_by_query")).toBe("deletes every matching document");
    expect(irreversibleReason("POST", "/orders/_update_by_query?conflicts=proceed")).toBe(
      "rewrites every matching document",
    );
    expect(irreversibleReason("POST", "/_transform/t1/_reset")).toBe("deletes the job's results");
    expect(irreversibleReason("PUT", "/orders/_doc/1")).toBeNull();
    expect(irreversibleReason("POST", "/_reindex")).toBeNull();
  });

  it("finds deletes hidden in _bulk and _aliases bodies", async () => {
    const { irreversibleReason } = await import("./endpoints");
    const bulk = [
      '{"index":{"_index":"a"}}',
      '{"delete":"not an action, a source field"}',
      '{"delete":{"_index":"a","_id":"1"}}',
      '{"delete":{"_index":"a","_id":"2"}}',
    ].join("\n");
    expect(irreversibleReason("POST", "/_bulk", bulk)).toBe("contains 2 delete actions");
    expect(irreversibleReason("POST", "/_bulk", '{"index":{}}\n{"a":1}')).toBeNull();
    const aliases = JSON.stringify({
      actions: [{ add: { index: "a", alias: "x" } }, { remove_index: { index: "orders" } }],
    });
    expect(irreversibleReason("POST", "/_aliases", aliases)).toBe("removes index orders");
    expect(
      irreversibleReason("POST", "/_aliases", JSON.stringify({ actions: [{ add: { index: "a", alias: "x" } }] })),
    ).toBeNull();
  });

  it("does not treat clearing search state as destructive", async () => {
    const { irreversibleReason, isWriteRequest } = await import("./endpoints");
    for (const path of ["/_search/scroll", "/_pit", "/_async_search/abc", "/_eql/search/abc", "/_query/async/abc"]) {
      expect(irreversibleReason("DELETE", path)).toBeNull();
      expect(isWriteRequest("DELETE", path)).toBe(false);
    }
  });
});
