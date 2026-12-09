// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Connection } from "./types";
import type { EsResponse } from "@/platform/bindings/EsResponse";
import type { FieldInfo } from "./fields";

const esRequest = vi.fn();
vi.mock("@/platform/backend", () => ({ isTauri: false, esRequest: (...a: unknown[]) => esRequest(...a) }));
const { hydrateConnections, selectActive, useConnectionsStore } = await import("./store");

const ok = (body: unknown): EsResponse => ({
  status: 200,
  statusText: "OK",
  contentType: "application/json",
  body: JSON.stringify(body),
  durationMs: 1,
  sizeBytes: 1,
});
const a: Connection = { id: "a", name: "A", url: "http://a:9200", authType: "none" };
const b: Connection = { id: "b", name: "B", url: "http://b:9200", authType: "none" };

function cluster(name: string) {
  return (args: { path: string }) => {
    if (args.path === "/") return Promise.resolve(ok({ cluster_name: name, version: { number: "8.17.0" } }));
    if (args.path.startsWith("/_cat/indices"))
      return Promise.resolve(ok([{ index: `${name}-orders` }, { index: `${name}-app` }]));
    return Promise.resolve(ok([{ alias: `${name}-logs` }]));
  };
}

function fieldCaps(byConnection: Record<string, string[]>) {
  return (args: { connection: { id: string }; path: string }) => {
    if (args.path.includes("_field_caps")) {
      const fields = Object.fromEntries(
        (byConnection[args.connection.id] ?? []).map((n) => [n, { keyword: { type: "keyword", aggregatable: true } }]),
      );
      return Promise.resolve(ok({ fields }));
    }
    return cluster(args.connection.id)(args);
  };
}

const state = () => useConnectionsStore.getState();
const names = (fields: FieldInfo[]) => fields.map((f) => f.name);
const fieldCalls = () => esRequest.mock.calls.filter(([r]) => String(r.path).includes("_field_caps")).length;

function activate(c: Connection) {
  useConnectionsStore.setState({ connections: [a, b], activeConnectionId: c.id });
}

beforeEach(() => {
  esRequest.mockReset();
});

describe("connections store", () => {
  it("is idle without a connection and sends nothing until hydrated", async () => {
    // Hydration is a one-way switch per module instance, so this case loads a fresh one.
    vi.resetModules();
    const fresh = await import("./store");
    const freshState = () => fresh.useConnectionsStore.getState();
    expect(freshState().status).toEqual({ kind: "idle" });
    fresh.useConnectionsStore.setState({ connections: [a], activeConnectionId: "a" });
    freshState().reconnect();
    expect(esRequest).not.toHaveBeenCalled();
    localStorage.setItem("bakrac:connections", JSON.stringify([a]));
    localStorage.setItem("bakrac:activeConnectionId", JSON.stringify("a"));
    esRequest.mockImplementation(cluster("one"));
    await fresh.hydrateConnections();
    await vi.waitFor(() => expect(freshState().status).toMatchObject({ kind: "ok" }));
  });

  it("connects, then loads sorted index and alias names", async () => {
    esRequest.mockImplementation(cluster("one"));
    await hydrateConnections();
    useConnectionsStore.setState({ connections: [a], activeConnectionId: "a" });
    await vi.waitFor(() => expect(state().status).toEqual({ kind: "ok", info: { name: "one", version: "8.17.0" } }));
    await vi.waitFor(() => expect(state().indices).toEqual(["one-app", "one-logs", "one-orders"]));
    const paths = esRequest.mock.calls.map(([r]) => r.path);
    expect(paths[0]).toBe("/");
    expect(paths.slice(1).sort()).toEqual(["/_cat/aliases?h=alias&format=json", "/_cat/indices?h=index&format=json"]);
  });

  it("shows connecting as soon as the active connection is set", async () => {
    esRequest.mockImplementation(cluster("one"));
    await hydrateConnections();
    activate(a);
    expect(state().status).toEqual({ kind: "connecting" });
    expect(state().indices).toEqual([]);
    await vi.waitFor(() => expect(state().status).toMatchObject({ kind: "ok" }));
  });

  it("reports HTTP errors and exceptions", async () => {
    await hydrateConnections();
    esRequest.mockResolvedValueOnce({ ...ok({}), status: 401, statusText: "Unauthorized" });
    activate(a);
    await vi.waitFor(() => expect(state().status).toEqual({ kind: "error", message: "HTTP 401 Unauthorized" }));
    esRequest.mockRejectedValueOnce(new Error("Could not connect: refused"));
    state().select("b");
    await vi.waitFor(() => expect(state().status).toEqual({ kind: "error", message: "Could not connect: refused" }));
  });

  it("ignores a late answer from the previous connection", async () => {
    await hydrateConnections();
    let releaseA: (r: EsResponse) => void = () => {};
    esRequest.mockImplementation((args: { connection: { id: string }; path: string }) =>
      args.connection.id === "a" && args.path === "/"
        ? new Promise<EsResponse>((r) => (releaseA = r))
        : cluster("bee")(args),
    );
    activate(a);
    state().select("b");
    await vi.waitFor(() => expect(state().status).toMatchObject({ kind: "ok", info: { name: "bee" } }));
    releaseA(ok({ cluster_name: "slow-a", version: { number: "7.17.0" } }));
    await new Promise((r) => setTimeout(r));
    expect(state().status).toMatchObject({ kind: "ok", info: { name: "bee" } });
    await vi.waitFor(() => expect(state().indices).toContain("bee-orders"));
  });

  it("ignores a late index list from the previous connection", async () => {
    await hydrateConnections();
    const releaseA: (() => void)[] = [];
    esRequest.mockImplementation((args: { connection: { id: string }; path: string }) => {
      const answer = cluster(args.connection.id === "a" ? "slow-a" : "bee")(args);
      if (args.connection.id !== "a" || args.path === "/") return answer;
      return new Promise<EsResponse>((r) => releaseA.push(() => void answer.then(r)));
    });
    activate(a);
    await vi.waitFor(() => expect(releaseA).toHaveLength(2));
    state().select("b");
    await vi.waitFor(() => expect(state().indices).toEqual(["bee-app", "bee-logs", "bee-orders"]));
    releaseA.forEach((release) => release());
    await new Promise((r) => setTimeout(r));
    expect(state().indices).toEqual(["bee-app", "bee-logs", "bee-orders"]);
  });

  it("reconnects on request and refreshes indices only for the active connection", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(cluster("one"));
    activate(a);
    await vi.waitFor(() => expect(state().indices).toHaveLength(3));
    const calls = esRequest.mock.calls.length;
    state().reconnect();
    expect(state().status).toEqual({ kind: "connecting" });
    await vi.waitFor(() => expect(state().status).toMatchObject({ kind: "ok" }));
    expect(esRequest.mock.calls.length).toBeGreaterThan(calls);

    esRequest.mockImplementation(cluster("other"));
    await state().refreshIndices(b);
    expect(state().indices).toEqual(["one-app", "one-logs", "one-orders"]);
    await state().refreshIndices();
    expect(state().indices).toEqual(["other-app", "other-logs", "other-orders"]);
  });

  it("keeps the previous index list when refreshing fails", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(cluster("one"));
    activate(a);
    await vi.waitFor(() => expect(state().indices).toHaveLength(3));
    esRequest.mockRejectedValue(new Error("down"));
    await state().refreshIndices();
    expect(state().indices).toHaveLength(3);
  });

  it("does not serve one connection's fields to another", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(fieldCaps({ a: ["price"], b: ["title"] }));
    activate(a);
    expect(names(await state().getFields("orders", new Map()))).toEqual(["price"]);
    activate(b);
    expect(names(await state().getFields("orders", new Map()))).toEqual(["title"]);
  });

  it("caches fields until the cache is cleared", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(fieldCaps({ a: ["price"] }));
    activate(a);
    await state().getFields("orders", new Map());
    await state().getFields("orders", new Map());
    expect(fieldCalls()).toBe(1);
    state().clearFields();
    await state().getFields("orders", new Map());
    expect(fieldCalls()).toBe(2);
  });

  it("asks for fields again after a reconnect", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(fieldCaps({ a: ["price"] }));
    activate(a);
    await state().getFields("orders", new Map());
    await state().getFields("orders", new Map());
    expect(fieldCalls()).toBe(1);
    state().reconnect();
    await state().getFields("orders", new Map());
    expect(fieldCalls()).toBe(2);
  });

  it("asks again after a failed field request", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(fieldCaps({ a: ["price"] }));
    activate(a);
    await vi.waitFor(() => expect(state().status).toMatchObject({ kind: "ok" }));
    const fine = esRequest.getMockImplementation()!;
    esRequest.mockImplementationOnce(() => Promise.reject(new Error("down")));
    expect(await state().getFields("orders", new Map())).toEqual([]);
    esRequest.mockImplementation(fine);
    expect(names(await state().getFields("orders", new Map()))).toEqual(["price"]);
    expect(fieldCalls()).toBe(2);
  });

  it("returns no fields for an expression with an undefined variable, without a request", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(fieldCaps({ a: ["price"] }));
    activate(a);
    await vi.waitFor(() => expect(state().status).toMatchObject({ kind: "ok" }));
    expect(await state().getFields("${idx}", new Map())).toEqual([]);
    expect(fieldCalls()).toBe(0);
  });

  it("substitutes variables before asking for fields", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(fieldCaps({ a: ["price"] }));
    activate(a);
    await state().getFields("${idx}", new Map([["idx", "orders"]]));
    const [req] = esRequest.mock.calls.find(([r]) => String(r.path).includes("_field_caps"))!;
    expect(req.path.startsWith("/orders/_field_caps")).toBe(true);
  });

  it("puts the first saved connection in use and leaves it there when more are saved", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(cluster("one"));
    state().save(a);
    expect(state().activeConnectionId).toBe("a");
    state().save(b);
    expect(state().activeConnectionId).toBe("a");
    expect(state().connections).toEqual([a, b]);
  });

  it("takes a saved connection into use when the stored one no longer exists", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(cluster("one"));
    useConnectionsStore.setState({ connections: [a], activeConnectionId: "gone" });
    state().save(b);
    expect(state().activeConnectionId).toBe("b");
  });

  it("falls back to the first when the connection in use is removed", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(cluster("one"));
    state().save(a);
    state().save(b);
    state().select("b");
    expect(selectActive(state())).toEqual(b);
    state().remove("b");
    expect(state().activeConnectionId).toBe("a");
    state().remove("a");
    expect(state().activeConnectionId).toBeNull();
    expect(selectActive(state())).toBeNull();
    expect(state().status).toEqual({ kind: "idle" });
  });

  it("keeps the active connection when another one is saved or removed", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(cluster("one"));
    state().save(a);
    state().save(b);
    state().select("a");
    state().save({ ...b, name: "B2" });
    expect(state().activeConnectionId).toBe("a");
    state().remove("b");
    expect(state().activeConnectionId).toBe("a");
    expect(state().connections).toEqual([a]);
  });

  it("reconnects when the active connection is saved, once even if its address changed", async () => {
    await hydrateConnections();
    esRequest.mockImplementation(cluster("one"));
    state().save(a);
    await vi.waitFor(() => expect(state().indices).toHaveLength(3));
    esRequest.mockClear();
    state().save({ ...a, name: "Renamed" });
    expect(state().status).toEqual({ kind: "connecting" });
    await vi.waitFor(() => expect(state().indices).toHaveLength(3));
    expect(esRequest.mock.calls.filter(([r]) => r.path === "/")).toHaveLength(1);

    esRequest.mockClear();
    state().save({ ...a, url: "http://moved:9200" });
    await vi.waitFor(() => expect(state().indices).toHaveLength(3));
    expect(esRequest.mock.calls.filter(([r]) => r.path === "/")).toHaveLength(1);
  });

  it("loads stored connections and connects to the active one", async () => {
    localStorage.setItem("bakrac:connections", JSON.stringify([a, b]));
    localStorage.setItem("bakrac:activeConnectionId", JSON.stringify("b"));
    esRequest.mockImplementation(cluster("bee"));
    await hydrateConnections();
    expect(state().connections).toEqual([a, b]);
    expect(state().activeConnectionId).toBe("b");
    await vi.waitFor(() => expect(state().status).toMatchObject({ kind: "ok", info: { name: "bee" } }));
  });

  it("stores the list and the active id under their keys", async () => {
    esRequest.mockImplementation(cluster("one"));
    await hydrateConnections();
    state().save(a);
    await vi.waitFor(() => {
      expect(JSON.parse(localStorage.getItem("bakrac:connections")!)).toEqual([a]);
      expect(JSON.parse(localStorage.getItem("bakrac:activeConnectionId")!)).toBe("a");
    });
  });
});
