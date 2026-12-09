// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { esRequest, toBackendError } from "./backend";
import type { ConnectionInfo } from "@/platform/bindings/ConnectionInfo";

const conn: ConnectionInfo = { id: "c1", url: "http://localhost:9200", authType: "none" };
const request = { connection: conn, method: "GET", path: "/_search" };

function fetchReturns(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status }))),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("esRequest in the browser", () => {
  it("turns a dev-proxy error into a BackendError with its kind", async () => {
    fetchReturns(502, { error: { kind: "timeout", message: "Request timed out after 30 s" } });
    await expect(esRequest(request)).rejects.toMatchObject({
      name: "BackendError",
      kind: "timeout",
      message: "Request timed out after 30 s",
    });
  });

  it("keeps the text of a plain-string dev-proxy error", async () => {
    fetchReturns(500, { error: "proxy exploded" });
    await expect(esRequest(request)).rejects.toMatchObject({ kind: "network", message: "proxy exploded" });
  });

  it("fails as stopped when the signal is already aborted", async () => {
    await expect(esRequest({ ...request, signal: AbortSignal.abort() })).rejects.toMatchObject({
      kind: "stopped",
      message: "Request stopped",
    });
  });
});

describe("toBackendError", () => {
  it("keeps the text of an error that is not the backend's shape", () => {
    expect(toBackendError("plugin failed")).toMatchObject({ kind: "network", message: "plugin failed" });
    expect(toBackendError({ kind: "keychain", message: "locked" })).toMatchObject({
      kind: "keychain",
      message: "locked",
    });
    expect(toBackendError(new Error("boom")).message).toBe("boom");
  });
});
