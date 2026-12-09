import { describe, expect, it, vi } from "vitest";
import { parseRequests } from "@/core/parser";
import { fieldDiagnostics, fieldUses, lintBody, lintRequests, maskBody } from "./lint";
import { parseJson } from "@/core/json";
import type { FieldInfo } from "@/features/connections";

const fields: FieldInfo[] = [
  { name: "title", type: "text", aggregatable: false },
  { name: "title.keyword", type: "keyword", aggregatable: true },
  { name: "body", type: "text", aggregatable: false },
  { name: "status", type: "keyword", aggregatable: true },
  { name: "blob", type: "keyword", aggregatable: false },
];

const uses = (json: string) => {
  const r = parseJson(json);
  if (!("value" in r)) throw new Error(r.error.message);
  return fieldUses(r.value).map((u) => `${u.use}:${u.name}`);
};

/** Diagnostics for a whole document, as `severity text-under-the-mark: message`. */
async function lint(doc: string, getFields = () => Promise.resolve(fields)) {
  const diagnostics = await lintRequests(parseRequests(doc), (from, to) => doc.slice(from, to), getFields);
  return diagnostics.map((d) => `${d.severity} ${doc.slice(d.from, d.to)}: ${d.message}`);
}

describe("maskBody", () => {
  it("blanks comments and turns unquoted placeholders into numbers without moving text", () => {
    const body = '{\n  // note\n  "size": ${size}, /* x */\n  # hash\n  "q": "${q}", "lit": $${raw}\n}';
    const masked = maskBody(body);
    expect(masked).toHaveLength(body.length);
    expect(masked).toBe('{\n         \n  "size": 0      ,        \n        \n  "q": "${q}", "lit": $${raw}\n}');
  });

  it("leaves comment markers inside strings alone", () => {
    expect(maskBody('{"url": "http://x/#a"}')).toBe('{"url": "http://x/#a"}');
  });
});

describe("lintBody", () => {
  it("reports syntax errors at their place in the document", async () => {
    const doc = 'GET /a/_search\n{\n  "size": 1,\n}\n\nGET /b';
    expect(await lint(doc)).toEqual(["error ,: Trailing comma before '}'"]);
  });

  it("accepts comments and placeholders the way requests are sent", async () => {
    expect(await lint('GET /a/_search\n{\n  # first\n  "size": ${n}, // max\n  "query": ${q}\n}')).toEqual([]);
  });

  it("checks NDJSON bodies line by line", async () => {
    const doc = 'POST _bulk\n{ "index": { "_index": "a" } }\n{ "f": 1 }\n{ "index": {} \n{ "f": 2 }';
    expect(await lint(doc)).toEqual(["error  : Missing '}'"]);
    const [r] = parseRequests(doc);
    expect(lintBody(r, doc.slice(r.bodyFrom, r.bodyTo)).values).toHaveLength(2);
  });
});

describe("fieldUses", () => {
  it("finds fields in term-level queries, aggregations and sorts", () => {
    expect(
      uses('{"query": {"bool": {"filter": [{"term": {"title": "x"}}, {"terms": {"status": ["a"], "boost": 2}}]}}}'),
    ).toEqual(["term:title", "term:status", "term:boost"]);
    expect(
      uses('{"aggs": {"by": {"terms": {"field": "title"}, "aggs": {"avg": {"avg": {"field": "price"}}}}}}'),
    ).toEqual(["aggregate:title", "aggregate:price"]);
    expect(uses('{"sort": ["_score", "title", {"status": "asc"}, {"_geo_distance": {}}]}')).toEqual([
      "aggregate:title",
      "aggregate:status",
    ]);
    expect(uses('{"sort": {"title": "desc"}}')).toEqual(["aggregate:title"]);
  });

  it("skips aggregations that work on text and queries inside a filter aggregation's field option", () => {
    expect(
      uses('{"aggs": {"s": {"significant_text": {"field": "body"}}, "f": {"filter": {"exists": {"field": "body"}}}}}'),
    ).toEqual([]);
    // Outside "aggs", a "field" option is not an aggregation.
    expect(uses('{"query": {"range": {"field": "x"}}}')).toEqual([]);
  });
});

describe("fieldDiagnostics", () => {
  it("warns about term queries on text fields and suggests the keyword subfield", async () => {
    expect(await lint('GET /a/_search\n{ "query": { "term": { "title": "x" } } }')).toEqual([
      'warning "title": "title" is a text field, so this matches its analyzed tokens, not the original value. Use "title.keyword" for exact values, or a match query.',
    ]);
    expect(await lint('GET /a/_search\n{ "query": { "term": { "body": "x" } } }')).toEqual([
      'warning "body": "body" is a text field, so this matches its analyzed tokens, not the original value. Use a match query instead.',
    ]);
  });

  it("warns about aggregating or sorting on fields without doc values", async () => {
    expect(
      await lint('GET /a/_search\n{ "aggs": { "by": { "terms": { "field": "title" } } }, "sort": ["blob"] }'),
    ).toEqual([
      'warning "title": "title" is a text field and cannot be used to aggregate or sort. Use "title.keyword".',
      'warning "blob": "blob" cannot be used to aggregate or sort: it has no doc values.',
    ]);
  });

  it("leaves unknown fields and fitting uses alone", () => {
    const u = [
      { name: "status", from: 0, to: 1, use: "term" as const },
      { name: "missing", from: 0, to: 1, use: "aggregate" as const },
    ];
    expect(fieldDiagnostics(u, fields)).toEqual([]);
  });

  it("only looks up fields for requests that need them", async () => {
    const getFields = vi.fn(() => Promise.resolve(fields));
    await lint(
      'GET /a/_search\n{ "query": { "match": { "title": "x" } } }\n\nGET /b/_search\n{ "sort": ["title"] }',
      getFields,
    );
    expect(getFields).toHaveBeenCalledTimes(1);
    expect(getFields).toHaveBeenCalledWith("b");
  });
});
