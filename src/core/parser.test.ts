import { describe, expect, it } from "vitest";
import { parseRequests, requestAtPos, requestsInRange } from "./parser";
import { formatBody } from "./format";

const doc = `# comment
GET /

GET _cat/indices?v

POST /products/_search
{
  "query": { "match_all": {} }
}

PUT /orders/_bulk
{"index":{}}
{"a":1}
`;

describe("parseRequests", () => {
  it("splits requests and bodies", () => {
    const reqs = parseRequests(doc);
    expect(reqs.map((r) => [r.method, r.path])).toEqual([
      ["GET", "/"],
      ["GET", "_cat/indices?v"],
      ["POST", "/products/_search"],
      ["PUT", "/orders/_bulk"],
    ]);
    expect(reqs[0].body).toBe("");
    expect(reqs[2].body).toBe('{\n  "query": { "match_all": {} }\n}');
    expect(reqs[3].body).toBe('{"index":{}}\n{"a":1}');
  });

  it("body range covers exactly the body text", () => {
    const reqs = parseRequests(doc);
    const r = reqs[2];
    expect(doc.slice(r.bodyFrom, r.bodyTo)).toBe(r.body);
    expect(doc.slice(r.from, r.to)).toBe(`POST /products/_search\n${r.body}`);
  });

  it("finds the request at a position including trailing blank lines", () => {
    const reqs = parseRequests(doc);
    const idx = doc.indexOf("GET _cat");
    expect(requestAtPos(reqs, idx)?.path).toBe("_cat/indices?v");
    expect(requestAtPos(reqs, idx + 19)?.path).toBe("_cat/indices?v");
    expect(requestAtPos(reqs, 0)).toBeNull();
  });

  it("selection returns overlapping requests", () => {
    const reqs = parseRequests(doc);
    const from = doc.indexOf("GET /");
    const to = doc.indexOf("POST") + 4;
    expect(requestsInRange(reqs, from, to).map((r) => r.method)).toEqual(["GET", "GET", "POST"]);
  });
});

describe("bodyHasComments", () => {
  it("is set only for comments inside the body range", () => {
    const doc = `GET _search
# before the body
{
  # inside
  "size": 1
}
# after the body

GET _count
{ "query": { "match_all": {} } }
`;
    const [a, b] = parseRequests(doc);
    expect(a.bodyHasComments).toBe(true);
    expect(b.bodyHasComments).toBe(false);
    const plain = parseRequests('GET _search\n# note\n{\n  "size": 1\n}\n# trailing\n')[0];
    expect(plain.bodyHasComments).toBe(false);
  });
});

describe("formatBody", () => {
  it("pretty prints JSON", () => {
    expect(formatBody('{"a":{"b":1}}')).toBe('{\n  "a": {\n    "b": 1\n  }\n}');
  });
  it("keeps a single-line NDJSON body on one line", () => {
    expect(formatBody('{ "delete": { "_index": "a", "_id": "1" } }', true)).toBe('{"delete":{"_index":"a","_id":"1"}}');
  });
  it("compacts a pretty-printed NDJSON action that spans lines only when it is valid per line", () => {
    expect(formatBody('{"index":{}}\n{"a":1}', true)).toBe('{"index":{}}\n{"a":1}');
    expect(formatBody('{\n  "index": {}\n}', true)).toBeNull();
  });
  it("compacts NDJSON", () => {
    expect(formatBody('{"index": {}}\n{ "a" : 1 }')).toBe('{"index":{}}\n{"a":1}');
  });
  it("returns null for invalid input", () => {
    expect(formatBody("{ nope")).toBeNull();
  });
});

describe("matchMethodLine", async () => {
  const { matchMethodLine } = await import("./parser");
  it("accepts method lines and rejects everything else", () => {
    expect(matchMethodLine("GET /orders/_search")).toEqual({ method: "GET", path: "/orders/_search" });
    expect(matchMethodLine("  get _cat/indices?v  ")).toEqual({ method: "GET", path: "_cat/indices?v" });
    expect(matchMethodLine("DELETE")).toEqual({ method: "DELETE", path: "" });
    expect(matchMethodLine("GET/orders")).toEqual({ method: "GET", path: "/orders" });
    expect(matchMethodLine("GETS /x")).toBeNull();
    expect(matchMethodLine("GET /a b")).toBeNull();
    expect(matchMethodLine("FETCH /x")).toBeNull();
    expect(matchMethodLine('  "get": 1')).toBeNull();
  });
  it("stays fast on long whitespace-heavy lines", () => {
    const line = "GET " + " ".repeat(200_000) + "x" + " ".repeat(200_000) + "y";
    const started = performance.now();
    expect(matchMethodLine(line)).toBeNull();
    expect(performance.now() - started).toBeLessThan(200);
  });
});
