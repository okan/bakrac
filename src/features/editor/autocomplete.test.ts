import { describe, expect, it } from "vitest";
import { complete, labels } from "./testing";
import type { TransactionSpec } from "@codemirror/state";

describe("path completion", () => {
  it("offers indices and root endpoints after GET /", async () => {
    const res = await complete("GET /pro|", ["products", "orders"]);
    expect(labels(res)).toContain("products");
    expect(labels(res)).toContain("_search");
    expect(res?.from).toBe("GET /".length);
  });
  it("offers index endpoints after an index", async () => {
    const res = await complete("GET /products/_se|", ["products"]);
    expect(labels(res)).toContain("_search");
    expect(labels(res)).not.toContain("_cat");
  });
  it("offers _cat sub endpoints", async () => {
    expect(labels(await complete("GET _cat/|"))).toContain("indices");
  });
  it("offers query params", async () => {
    const res = await complete("GET /products/_search?si|");
    expect(labels(res)).toContain("size");
    expect(labels(res)).toContain("pretty");
  });
});

describe("body completion", () => {
  it("offers search body keys at top level inside a string", async () => {
    const res = await complete('GET /products/_search\n{\n  "qu|\n}');
    expect(labels(res)).toContain("query");
    expect(labels(res)).not.toContain("bottom_right");
    // range starts after the opening quote
    expect(res?.from).toBe('GET /products/_search\n{\n  "'.length);
  });
  it("offers search body keys when typed without quotes", async () => {
    const res = await complete("GET /products/_search\n{\n  qu|\n}");
    expect(labels(res)).toContain("query");
  });
  it("offers query types inside query", async () => {
    const res = await complete('GET /_search\n{\n  "query": {\n    "|"\n  }\n}');
    expect(labels(res)).toContain("bool");
    expect(labels(res)).toContain("match");
    expect(labels(res)).not.toContain("size");
  });
  it("offers bool clauses inside bool", async () => {
    const res = await complete('GET /_search\n{"query": {"bool": {"mu|');
    expect(labels(res)).toEqual(expect.arrayContaining(["must", "must_not"]));
  });
  it("offers query types inside must array objects", async () => {
    const res = await complete('GET /_search\n{"query": {"bool": {"must": [{"|');
    expect(labels(res)).toContain("match");
  });
  it("offers field options under match", async () => {
    const res = await complete('GET /_search\n{"query": {"match": {"name": {"|');
    expect(labels(res)).toEqual(expect.arrayContaining(["query", "operator", "fuzziness"]));
  });
  it("offers values for operator", async () => {
    const res = await complete('GET /_search\n{"query": {"match": {"name": {"operator": |');
    expect(labels(res)).toEqual(["and", "or"]);
  });
  it("offers values inside quotes", async () => {
    const res = await complete('GET /_search\n{"query": {"match": {"name": {"operator": "a|"');
    expect(labels(res)).toEqual(["and", "or"]);
  });
  it("offers agg types under an agg name", async () => {
    const res = await complete('GET /_search\n{"aggs": {"by_tag": {"|');
    expect(labels(res)).toContain("terms");
    expect(labels(res)).toContain("date_histogram");
  });
  it("offers mapping field options under properties", async () => {
    const res = await complete('PUT /products\n{"mappings": {"properties": {"name": {"|');
    expect(labels(res)).toContain("type");
  });
  it("offers mapping types as values for type", async () => {
    const res = await complete('PUT /products\n{"mappings": {"properties": {"name": {"type": "|');
    expect(labels(res)).toContain("keyword");
  });
  it("offers index-create keys for PUT /index", async () => {
    expect(labels(await complete('PUT /products\n{"|'))).toEqual(["settings", "mappings", "aliases"]);
  });
  it("returns nothing on an empty body line without typing", async () => {
    expect(await complete("GET /_search\n{\n  |\n}")).toBeNull();
  });
});

describe("completion apply", () => {
  it("inserts arrays for bool clauses and objects for query types", async () => {
    const { EditorState } = await import("@codemirror/state");
    const run = async (docWithCursor: string, label: string) => {
      const pos = docWithCursor.indexOf("|");
      const doc = docWithCursor.slice(0, pos) + docWithCursor.slice(pos + 1);
      // Minimal stand-in for EditorView: apply() only needs state and dispatch.
      const view = {
        state: EditorState.create({ doc, selection: { anchor: pos } }),
        dispatch(spec: TransactionSpec) {
          this.state = this.state.update(spec).state;
        },
      };
      const res = await complete(docWithCursor);
      const opt = res!.options.find((o) => o.label === label)!;
      (opt.apply as (v: unknown, c: typeof opt, f: number, t: number) => void)(view, opt, res!.from, pos);
      return view.state.doc.toString();
    };
    expect(await run('GET /_search\n{"query": {"bool": {"mu|', "must")).toBe(
      'GET /_search\n{"query": {"bool": {"must": []',
    );
    expect(await run('GET /_search\n{"query": {"bo|"', "bool")).toBe('GET /_search\n{"query": {"bool": {}');
    expect(await run('GET /_search\n{"si|', "size")).toBe('GET /_search\n{"size": ');
  });
});

describe("field completion from mappings", () => {
  const fields = [
    { name: "name", type: "text" },
    { name: "name.keyword", type: "keyword" },
    { name: "price", type: "float" },
    { name: "created_at", type: "date" },
    { name: "items", type: "nested" },
    { name: "items.quantity", type: "integer" },
    { name: "location", type: "geo_point" },
  ];
  it("offers fields as keys inside match, text first", async () => {
    const res = await complete('GET /products/_search\n{"query": {"match": {"|', [], false, fields);
    expect(labels(res)).toEqual(expect.arrayContaining(["name", "price", "created_at"]));
    expect(labels(res)).not.toContain("items");
    expect(res!.options.find((o) => o.label === "name")!.boost).toBe(1);
  });
  it("offers only numeric, date and ip fields inside range", async () => {
    const res = await complete('GET /products/_search\n{"query": {"range": {"|', [], false, fields);
    expect(labels(res)).toEqual(["price", "created_at", "items.quantity"]);
  });
  it("filters by aggregation type for field values", async () => {
    const terms = await complete('GET /products/_search\n{"aggs": {"a": {"terms": {"field": "|', [], false, fields);
    expect(labels(terms)).toEqual(["name.keyword", "price", "created_at", "items.quantity"]);
    const dh = await complete(
      'GET /products/_search\n{"aggs": {"a": {"date_histogram": {"field": "|',
      [],
      false,
      fields,
    );
    expect(labels(dh)).toEqual(["created_at"]);
  });
  it("offers nested fields for nested.path", async () => {
    const res = await complete('GET /products/_search\n{"query": {"nested": {"path": "|', [], false, fields);
    expect(labels(res)).toEqual(["items"]);
  });
  it("offers fields inside _source and sort arrays", async () => {
    const src = await complete('GET /products/_search\n{"_source": ["|', [], false, fields);
    expect(labels(src)).toContain("price");
    const sort = await complete('GET /products/_search\n{"sort": ["|', [], false, fields);
    expect(labels(sort)).toEqual(expect.arrayContaining(["price", "_score"]));
  });
  it("offers fields as sort object keys with _score", async () => {
    const res = await complete('GET /products/_search\n{"sort": [{"|', [], false, fields);
    expect(labels(res)).toEqual(expect.arrayContaining(["created_at", "_score"]));
  });
  it("suggests aggregation options, not fields, inside terms and range aggregations", async () => {
    const terms = await complete('GET /products/_search\n{"aggs": {"by": {"terms": {"s|', [], false, fields);
    expect(labels(terms)).toEqual(expect.arrayContaining(["size", "shard_size"]));
    expect(labels(terms)).not.toContain("price");
    const range = await complete('GET /products/_search\n{"aggs": {"r": {"range": {"|', [], true, fields);
    expect(labels(range)).toEqual(expect.arrayContaining(["field", "ranges"]));
    expect(labels(range)).not.toContain("price");
  });
  it("suggests aggregation options inside composite sources", async () => {
    const res = await complete(
      'GET /products/_search\n{"aggs": {"c": {"composite": {"sources": [{"n": {"terms": {"f|',
      [],
      false,
      fields,
    );
    expect(labels(res)).toContain("field");
    expect(labels(res)).not.toContain("price");
  });
  it("still suggests fields for terms and range queries", async () => {
    const terms = await complete('GET /products/_search\n{"query": {"terms": {"|', [], true, fields);
    expect(labels(terms)).toContain("name.keyword");
    const range = await complete(
      'GET /products/_search\n{"query": {"bool": {"filter": [{"range": {"|',
      [],
      true,
      fields,
    );
    expect(labels(range)).toEqual(["price", "created_at", "items.quantity"]);
  });
  it("falls back to DSL keys when no mapping is available", async () => {
    const res = await complete('GET /products/_search\n{"query": {"match": {"|', [], false, []);
    expect(res).toBeNull();
  });
});

describe("variable completion", () => {
  const vars = new Map([
    ["index", "orders"],
    ["size", "10"],
  ]);
  it("offers variable names after ${ in paths and bodies", async () => {
    const path = await complete("GET /${in|", [], false, undefined, vars);
    expect(labels(path)).toEqual(["index", "size"]);
    expect(path?.from).toBe("GET /${".length);
    const body = await complete('GET /_search\n{"size": "${|"}', [], false, undefined, vars);
    expect(labels(body)).toEqual(["index", "size"]);
  });
  it("adds the closing brace only when missing", async () => {
    const { EditorState } = await import("@codemirror/state");
    const run = async (doc: string) => {
      const pos = doc.indexOf("|");
      const text = doc.slice(0, pos) + doc.slice(pos + 1);
      const view = {
        state: EditorState.create({ doc: text, selection: { anchor: pos } }),
        dispatch(spec: TransactionSpec) {
          this.state = this.state.update(spec).state;
        },
      };
      const res = await complete(doc, [], false, undefined, vars);
      const opt = res!.options.find((o) => o.label === "index")!;
      (opt.apply as (v: unknown, c: typeof opt, f: number, t: number) => void)(view, opt, res!.from, pos);
      return { doc: view.state.doc.toString(), cursor: view.state.selection.main.head };
    };
    expect(await run("GET /${|")).toEqual({ doc: "GET /${index}", cursor: "GET /${index}".length });
    expect(await run("GET /${|}/_search")).toEqual({ doc: "GET /${index}/_search", cursor: "GET /${index}".length });
  });
});
