import { describe, expect, it } from "vitest";
import { substituteBody, substitutePath } from "./placeholders";

const values = new Map([
  ["index", "orders"],
  ["size", "10"],
  ["flag", "true"],
  ["q", 'say "hi"'],
  ["env", "prod"],
  ["filter", '{"term": {"status": "paid"}}'],
]);

describe("substitutePath", () => {
  it("inserts raw values and reports missing names", () => {
    expect(substitutePath("/${index}/_search?size=${size}", values)).toEqual({
      result: "/orders/_search?size=10",
      missing: [],
    });
    expect(substitutePath("/${nope}/_search", values)).toEqual({ result: "/${nope}/_search", missing: ["nope"] });
  });
});

describe("substituteBody", () => {
  it("turns whole quoted placeholders into JSON values when they are not strings", () => {
    const body = '{"size": "${size}", "track_scores": "${flag}", "query": "${filter}"}';
    expect(JSON.parse(substituteBody(body, values).result)).toEqual({
      size: 10,
      track_scores: true,
      query: { term: { status: "paid" } },
    });
  });
  it("escapes string values and partial placeholders", () => {
    const body = '{"query": {"match": {"msg": "${q}"}}, "index": "logs-${env}-*"}';
    expect(JSON.parse(substituteBody(body, values).result)).toEqual({
      query: { match: { msg: 'say "hi"' } },
      index: "logs-prod-*",
    });
  });
  it("inserts raw values outside strings and keeps NDJSON lines intact", () => {
    const body = '{"index": {"_index": "${index}"}}\n{"n": ${size}}';
    expect(substituteBody(body, values).result).toBe('{"index": {"_index": "orders"}}\n{"n": 10}');
  });
  it("reports missing names and leaves them in place", () => {
    expect(substituteBody('{"a": "${missing}"}', values)).toEqual({
      result: '{"a": "${missing}"}',
      missing: ["missing"],
    });
  });
  it("sends $${name} as the literal text ${name}, producing valid JSON", () => {
    const out = substituteBody('{"a": "$${index}", "b": "$${undefined_name}"}', values);
    expect(out.missing).toEqual([]);
    expect(JSON.parse(out.result)).toEqual({ a: "${index}", b: "${undefined_name}" });
  });
  it("keeps object keys as strings even for numeric values", () => {
    const out = substituteBody('{"${size}": true, "x": "${size}"}', values);
    expect(JSON.parse(out.result)).toEqual({ "10": true, x: 10 });
  });
  it("treats a placeholder after an escaped quote as part of the longer string", () => {
    const out = substituteBody('{"q": "say \\"${size}"}', values);
    expect(JSON.parse(out.result)).toEqual({ q: 'say "10' });
  });
  it("leaves placeholders in comments alone", () => {
    const out = substituteBody('{"size": 1 /* later: ${nope} */, // or ${also_nope}\n"a": "${index}"}', values);
    expect(out.missing).toEqual([]);
    expect(out.result).toContain("${nope}");
    expect(out.result).toContain('"a": "orders"');
  });
});

describe("substitutePath escapes", () => {
  it("sends $${name} literally", () => {
    expect(substitutePath("/${index}/_doc/$${index}", values)).toEqual({
      result: "/orders/_doc/${index}",
      missing: [],
    });
  });
});
