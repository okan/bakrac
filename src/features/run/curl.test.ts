import { describe, expect, it } from "vitest";
import { toCurl } from "./curl";
import type { Connection } from "@/features/connections";
import type { ParsedRequest } from "@/core/parser";

const req = (method: string, path: string, body = ""): ParsedRequest => ({
  method,
  path,
  body,
  from: 0,
  to: 0,
  bodyFrom: 0,
  bodyTo: 0,
  line: 1,
  bodyHasComments: false,
});
const conn: Connection = {
  id: "1",
  name: "Prod",
  url: "https://es.example.com:9200///",
  authType: "basic",
  username: "elastic",
};

describe("toCurl", () => {
  it("builds a request with auth and a JSON body", () => {
    expect(toCurl(req("POST", "orders/_search", '{"size":1}'), conn)).toBe(
      [
        "curl -XPOST",
        "'https://es.example.com:9200/orders/_search'",
        "-u 'elastic'",
        "-H 'Content-Type: application/json'",
        `-d '{"size":1}'`,
      ].join(" \\\n  "),
    );
  });
  it("uses NDJSON for bulk and adds the trailing newline", () => {
    const out = toCurl(req("POST", "/_bulk", '{"index":{}}\n{"a":1}'), { ...conn, authType: "none" });
    expect(out).toContain("-H 'Content-Type: application/x-ndjson'");
    expect(out).toContain(`-d '{"index":{}}\n{"a":1}\n'`);
    expect(out).not.toContain("-u ");
  });
  it("escapes single quotes and falls back to localhost without a connection", () => {
    const out = toCurl(req("GET", "/_search", `{"q":"it's"}`), null);
    expect(out).toContain("'http://localhost:9200/_search'");
    expect(out).toContain(`-d '{"q":"it'\\''s"}'`);
  });
});
