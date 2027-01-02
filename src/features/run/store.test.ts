// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Text } from "@codemirror/state";
import type { Connection } from "@/features/connections";
import type { EsResponse } from "@/platform/bindings/EsResponse";
import type { ParsedRequest } from "@/core/parser";

const esRequest = vi.fn();
vi.mock("@/platform/backend", () => ({ isTauri: false, esRequest: (...a: unknown[]) => esRequest(...a) }));
const { useRunStore } = await import("./store");
const { useConnectionsStore } = await import("@/features/connections");
const { useHistoryStore } = await import("@/features/history");
const { useVariablesStore } = await import("@/features/variables");
const { useSettingsStore } = await import("@/features/settings");

const response = (status: number, body: unknown = {}): EsResponse => ({
  status,
  statusText: status < 300 ? "OK" : "Bad Request",
  contentType: "application/json",
  body: JSON.stringify(body),
  durationMs: 1,
  sizeBytes: 1,
});
const local: Connection = { id: "local", name: "Local", url: "http://l:9200", authType: "none" };
const production: Connection = { ...local, id: "prod", name: "Prod", environment: "production" };

function req(method: string, path: string, line: number): ParsedRequest {
  return { method, path, body: "", from: 0, to: 0, bodyFrom: 0, bodyTo: 0, line, bodyHasComments: false };
}
const get = (path: string, line = 1) => req("GET", path, line);

const run = () => useRunStore.getState();
const history = () => useHistoryStore.getState().history;
const start = (reqs: ParsedRequest[], doc: Text | null = null) => run().start(reqs, doc);
const activate = (c: Connection) => useConnectionsStore.setState({ connections: [c], activeConnectionId: c.id });

// Observe the last delivery before the run store releases its references.
let completed: ReturnType<typeof run>;
beforeEach(() => {
  completed = run();
  esRequest.mockReset();
  esRequest.mockImplementation(() => Promise.resolve(response(200)));
  return useRunStore.subscribe((state, prev) => {
    if (prev.running && !state.running) completed = prev;
  });
});

describe("run store", () => {
  it("runs a batch in order and records it in history", async () => {
    activate(local);
    expect(start([get("/a", 1), get("/b", 3)])).toBe("started");
    await vi.waitFor(() => expect(run().running).toBe(false));
    expect(completed.blocks.map((b) => b.path)).toEqual(["/a", "/b"]);
    expect(history().map((h) => h.path)).toEqual(["/b", "/a"]);
  });

  it("asks before a write on a production connection and runs it once confirmed", async () => {
    activate(production);
    expect(start([req("DELETE", "/orders", 1)])).toBe("confirm");
    expect(esRequest).not.toHaveBeenCalledWith(expect.objectContaining({ method: "DELETE" }));
    expect(run().pending?.items).toHaveLength(1);
    run().confirm();
    await vi.waitFor(() => expect(run().running).toBe(false));
    expect(completed.blocks).toHaveLength(1);
    expect(run().pending).toBeNull();
  });

  it("drops a pending batch on cancel without sending it", () => {
    activate(production);
    start([req("DELETE", "/orders", 1)]);
    run().cancel();
    expect(run().pending).toBeNull();
    expect(esRequest).not.toHaveBeenCalledWith(expect.objectContaining({ method: "DELETE" }));
  });

  it("ignores a second run while one is pending or running", async () => {
    activate(production);
    start([req("DELETE", "/orders", 1)]);
    expect(start([get("/a")])).toBe("busy");
    run().confirm();
    expect(start([get("/a")])).toBe("busy");
    await vi.waitFor(() => expect(run().running).toBe(false));
    expect(esRequest.mock.calls.filter(([a]) => a.method === "DELETE")).toHaveLength(1);
  });

  it("refuses to run without a connection", () => {
    expect(start([get("/")])).toBe("no-connection");
    expect(run().running).toBe(false);
  });

  it("does not send a request with an undefined variable", async () => {
    activate(local);
    start([get("/${idx}/_search")]);
    await vi.waitFor(() => expect(run().running).toBe(false));
    expect(completed.blocks[0]?.error).toBe("Not sent: undefined variable ${idx}");
    expect(esRequest).not.toHaveBeenCalledWith(expect.objectContaining({ path: expect.stringContaining("_search") }));
  });

  it("fills in variables from the variables store", async () => {
    activate(local);
    useVariablesStore.setState({ variables: [{ id: "v1", name: "idx", value: "orders" }] });
    start([get("/${idx}/_search")]);
    await vi.waitFor(() => expect(run().running).toBe(false));
    expect(completed.blocks[0]?.path).toBe("/orders/_search");
  });

  it("stops the running request and does not send the ones after it", async () => {
    activate(local);
    esRequest.mockImplementation((args: { path: string; signal?: AbortSignal }) =>
      args.path === "/slow"
        ? new Promise((_, reject) => args.signal?.addEventListener("abort", () => reject(new Error("aborted"))))
        : Promise.resolve(response(200)),
    );
    start([get("/slow", 1), get("/next", 3)]);
    await vi.waitFor(() => expect(esRequest).toHaveBeenCalledWith(expect.objectContaining({ path: "/slow" })));
    run().stop();
    await vi.waitFor(() => expect(run().running).toBe(false));
    expect(completed.blocks[0]?.stopped).toBe(true);
    expect(completed.blocks[1]?.error).toBe("Not sent: an earlier request was stopped");
    expect(esRequest).not.toHaveBeenCalledWith(expect.objectContaining({ path: "/next" }));
  });

  it("reads the request timeout before each request of a batch", async () => {
    activate(local);
    useSettingsStore.setState({ requestTimeoutMs: 10_000 });
    esRequest.mockImplementation((args: { path: string }) => {
      if (args.path === "/a") useSettingsStore.getState().setRequestTimeoutMs(30_000);
      return Promise.resolve(response(200));
    });
    start([get("/a", 1), get("/b", 3)]);
    await vi.waitFor(() => expect(run().running).toBe(false));
    expect(esRequest.mock.calls.map(([a]) => a.timeoutMs)).toEqual([10_000, 30_000]);
  });

  it("clears cached fields and reloads indices after a write", async () => {
    activate(local);
    const clearFields = vi.fn();
    const refreshIndices = vi.fn(() => Promise.resolve());
    useConnectionsStore.setState({ clearFields, refreshIndices });
    start([req("POST", "/a/_doc", 1)]);
    await vi.waitFor(() => expect(run().running).toBe(false));
    expect(clearFields).toHaveBeenCalledTimes(1);
    expect(refreshIndices).toHaveBeenCalledWith(local);
  });

  it("leaves the field cache alone after a read", async () => {
    activate(local);
    const clearFields = vi.fn();
    useConnectionsStore.setState({ clearFields });
    start([get("/a")]);
    await vi.waitFor(() => expect(run().running).toBe(false));
    expect(clearFields).not.toHaveBeenCalled();
  });

  it("reports where Elasticsearch located an error", async () => {
    activate(local);
    const doc = Text.of(["GET /a/_search", "{ bad }"]);
    esRequest.mockImplementation(() =>
      Promise.resolve(
        response(400, {
          error: { type: "parsing_exception", reason: "bad [x]", line: 1, col: 3 },
          status: 400,
        }),
      ),
    );
    const r = get("/a/_search");
    start([r], doc);
    await vi.waitFor(() => expect(run().running).toBe(false));
    expect(completed.serverErrors?.doc).toBe(doc);
    expect(completed.serverErrors?.errors[0]?.request.path).toBe("/a/_search");
    expect(completed.serverErrors?.errors[0]?.location).toBeDefined();
  });

  it("clears the marked errors after a batch that had none", async () => {
    activate(local);
    const doc = Text.of(["GET /a"]);
    start([get("/a")], doc);
    await vi.waitFor(() => expect(run().running).toBe(false));
    expect(completed.serverErrors).toEqual({ errors: [], doc, tabId: "" });
  });
});
