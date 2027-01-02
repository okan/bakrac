import { describe, expect, it } from "vitest";
import { renderBlocks, indentJsonText, DISPLAY_LIMIT, MAX_DISPLAY_LINE, PRETTY_LIMIT } from "./output";
import type { EsResponse } from "@/platform/bindings/EsResponse";

const res = (body: string, contentType = "application/json"): EsResponse => ({
  status: 200,
  statusText: "OK",
  contentType,
  body,
  durationMs: 1,
  sizeBytes: body.length,
});

describe("renderBlocks", () => {
  it("pretty prints JSON and keeps text responses plain", () => {
    const json = renderBlocks([{ method: "GET", path: "/", response: res('{"a":1}') }]);
    expect(json).toMatchObject({ display: '{\n  "a": 1\n}', plain: false, truncated: false });
    const cat = renderBlocks([{ method: "GET", path: "_cat/health", response: res("green\n", "text/plain") }]);
    expect(cat).toMatchObject({ plain: true, truncated: false });
  });

  it("keeps integers that JSON.parse would round", () => {
    const out = renderBlocks([{ method: "GET", path: "/", response: res('{"id":9223372036854775807}') }]);
    expect(out.text).toBe('{\n  "id": 9223372036854775807\n}');
    expect(out.display).toContain("9223372036854775807");
    expect(out.display).not.toContain("9223372036854776000");
  });

  it("offers a table only for a single hits response, including after a batch", () => {
    const search = { method: "GET", path: "/_search", response: res('{"hits":{"hits":[]}}') };
    const other = { method: "GET", path: "/", response: res("not json") };
    expect(renderBlocks([search, other]).hits).toBeUndefined();
    expect(renderBlocks([search]).hits).toEqual([]);
    expect(renderBlocks([search, other]).hits).toBeUndefined();
    expect(renderBlocks([other]).hits).toBeUndefined();
  });

  it("truncates huge bodies at a line break but keeps the full text for copying", () => {
    const hits = Array.from({ length: 60000 }, (_, i) => ({ _id: String(i), _source: { msg: "x".repeat(20) } }));
    const body = JSON.stringify({ hits: { hits } });
    const out = renderBlocks([{ method: "GET", path: "/_search", response: res(body) }]);
    expect(out.truncated).toBe(true);
    expect(out.plain).toBe(true);
    expect(out.text.length).toBeGreaterThan(DISPLAY_LIMIT);
    expect(out.display.length).toBeLessThan(DISPLAY_LIMIT + 200);
    expect(out.display).toContain("response truncated");
    expect(out.display.split("\n").every((l) => l.length < 1000)).toBe(true);
  });
});

describe("stopped requests", () => {
  it("shows the stop message without an error prefix and marks the block", () => {
    const one = renderBlocks([{ method: "POST", path: "/x/_delete_by_query", stopped: true, error: "Stopped." }]);
    expect(one.display).toBe("Stopped.");
    const two = renderBlocks([
      { method: "POST", path: "/x/_delete_by_query", stopped: true, error: "Stopped." },
      { method: "GET", path: "/x/_count", stopped: true, error: "Not sent: an earlier request was stopped" },
      { method: "GET", path: "/y", error: "Could not connect" },
    ]);
    expect(two.display).toContain("# POST /x/_delete_by_query [STOPPED]\nStopped.");
    expect(two.display).toContain("# GET /y [ERROR]\nError: Could not connect");
  });
});

describe("large and long output", () => {
  it("indents JSON text without parsing, including a cut-off prefix", () => {
    expect(indentJsonText('{"a":[1,{"b":"x,y{"}]}')).toBe(
      '{\n  "a": [\n    1,\n    {\n      "b": "x,y{"\n    }\n  ]\n}',
    );
    expect(indentJsonText('{"hits":[{"_id":"1"},{"_id":"2"')).toBe(
      '{\n  "hits": [\n    {\n      "_id": "1"\n    },\n    {\n      "_id": "2"',
    );
  });

  it("shows an indented start of JSON too large to parse, never as one huge line", () => {
    const doc = JSON.stringify({ _id: "x", _source: { msg: "y".repeat(40) } });
    const body = `{"hits":[${Array.from({ length: Math.ceil(PRETTY_LIMIT / doc.length) + 10 }, () => doc).join(",")}]}`;
    expect(body.length).toBeGreaterThan(PRETTY_LIMIT);
    const out = renderBlocks([{ method: "GET", path: "/_search", response: res(body) }]);
    expect(out.text).toBe(body);
    expect(out.truncated).toBe(true);
    expect(out.display.length).toBeLessThan(DISPLAY_LIMIT + 200);
    expect(out.display.startsWith('{\n  "hits": [\n    {')).toBe(true);
    const longest = out.display.split("\n").reduce((m, l) => Math.max(m, l.length), 0);
    expect(longest).toBeLessThanOrEqual(MAX_DISPLAY_LINE);
  });

  it("breaks very long plain-text lines for display only", () => {
    const line = "z".repeat(MAX_DISPLAY_LINE * 2 + 5);
    const out = renderBlocks([{ method: "GET", path: "/x", response: res(line, "text/plain") }]);
    expect(out.text).toBe(line);
    expect(out.display.split("\n").map((l) => l.length)).toEqual([MAX_DISPLAY_LINE, MAX_DISPLAY_LINE, 5]);
  });

  it("renders each block once across a batch", () => {
    let reads = 0;
    const counted = (body: string) => {
      const r = res(body);
      Object.defineProperty(r, "body", { get: () => (reads++, body) });
      return r;
    };
    const blocks = [{ method: "GET", path: "/a", response: counted('{"a":1}') }];
    renderBlocks(blocks);
    const afterFirst = reads;
    blocks.push({ method: "GET", path: "/b", response: counted('{"b":2}') });
    renderBlocks(blocks);
    renderBlocks(blocks);
    // Only the new block's body is read after the first render.
    expect(reads - afterFirst).toBe(afterFirst);
  });
});
