import { describe, expect, it } from "vitest";
import { responseDownload, responseFileName } from "./download";
import { DISPLAY_LIMIT } from "./output";

describe("responseFileName", () => {
  it("uses the path and a timestamp", () => {
    expect(responseFileName("/orders/_search", new Date("2027-01-01T21:06:07"))).toBe(
      "orders-_search-20270101-210607.json",
    );
  });

  it("falls back when the path is empty", () => {
    expect(responseFileName(undefined, new Date("2027-01-01T00:00:00"))).toBe("response-20270101-000000.json");
  });
});

describe("responseDownload", () => {
  const at = new Date("2027-01-01T21:06:07");
  const block = (body: string, contentType: string) => ({
    method: "GET",
    path: "/orders",
    response: { status: 200, statusText: "OK", contentType, body, durationMs: 1, sizeBytes: body.length },
  });

  it("preserves plain text beyond the display limit", () => {
    const body = "x".repeat(DISPLAY_LIMIT + 1) + "\n";
    expect(responseDownload([block(body, "text/plain; charset=UTF-8")], at)).toEqual({
      filename: "orders-20270101-210607.txt",
      contentType: "text/plain",
      body,
    });
  });

  it("keeps a JSON error response from Elasticsearch", () => {
    const error = block(
      '{"error":"index_not_found_exception"}',
      "application/vnd.elasticsearch+json;compatible-with=8",
    );
    error.response.status = 404;
    expect(responseDownload([error], at)).toEqual({
      filename: "orders-20270101-210607.json",
      contentType: "application/json",
      body: error.response.body,
    });
  });

  it("saves batch headers, original bodies and errors as text", () => {
    const json = '{"id":9223372036854775807}\n';
    const stopped = { method: "GET", path: "/other", stopped: true, error: "Stopped." };
    const payload = responseDownload([block(json, "application/json"), block("green ", "text/plain"), stopped], at);
    expect(payload).toEqual({
      filename: "response-20270101-210607.txt",
      contentType: "text/plain",
      body:
        "# GET /orders [200 OK]\n" + json + "\n\n# GET /orders [200 OK]\ngreen \n\n# GET /other [STOPPED]\nStopped.",
    });
  });

  it("does not generate a file without a response body", () => {
    expect(responseDownload([])).toBeNull();
    expect(responseDownload([block("", "text/plain")])).toBeNull();
    expect(responseDownload([{ method: "GET", path: "/", stopped: true, error: "Stopped." }])).toBeNull();
  });
});
