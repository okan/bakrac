import { create } from "zustand";
import { esRequest } from "@/platform/backend";
import { fetchFields, indexNamesFromCat, type FieldInfo } from "./fields";
import { substitutePath, type VariableValues } from "@/core/placeholders";
import { persisted } from "@/platform/persist";
import type { ClusterInfo, ClusterRootResponse, Connection } from "./types";
import { connectionInfo } from "./connectionInfo";

type ConnStatus =
  { kind: "idle" } | { kind: "connecting" } | { kind: "ok"; info: ClusterInfo } | { kind: "error"; message: string };

interface ConnectionsState {
  connections: Connection[];
  activeConnectionId: string | null;
  status: ConnStatus;
  indices: string[];
  save: (conn: Connection) => void;
  remove: (id: string) => void;
  select: (id: string | null) => void;
  reconnect: () => void;
  refreshIndices: (conn?: Connection) => Promise<void>;
  /** Resolves to [] when the fields cannot be read. */
  getFields: (rawIndexExpr: string, values: VariableValues) => Promise<FieldInfo[]>;
  clearFields: () => void;
}

export const selectActive = (s: Pick<ConnectionsState, "connections" | "activeConnectionId">): Connection | null =>
  s.connections.find((c) => c.id === s.activeConnectionId) ?? null;

/** What a connection is reached by. A change of it means a different cluster or login. */
const identityKey = (c: Connection | null) => (c ? `${c.id}|${c.url}|${c.authType}|${c.username ?? ""}` : "");

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Mapping fields per `${connectionId}|${indexExpr}`; cleared whenever the connection is (re)established. */
const fieldsCache = new Map<string, Promise<FieldInfo[]>>();

/** Bumped on every (re)connect. Answers that started under an older value are dropped. */
let epoch = 0;
/** Nothing is sent before the stored connections have been loaded. */
let hydrated = false;
let lastKey = "";

export const useConnectionsStore = create<ConnectionsState>()((set, get) => ({
  connections: [],
  activeConnectionId: null,
  status: { kind: "idle" },
  indices: [],

  save: (conn) => {
    const state = get();
    const { connections } = state;
    const exists = connections.some((c) => c.id === conn.id);
    const startedAt = epoch;
    set({
      connections: exists ? connections.map((c) => (c.id === conn.id ? conn : c)) : [...connections, conn],
      // Saving never switches connections; it only fills the gap when none is in use.
      ...(selectActive(state) ? {} : { activeConnectionId: conn.id }),
    });
    // A change that leaves the identity alone (a rename or a new password) has not reconnected yet.
    if (epoch === startedAt && get().activeConnectionId === conn.id) connectActive();
  },

  remove: (id) => {
    const { connections, activeConnectionId } = get();
    const next = connections.filter((c) => c.id !== id);
    set({
      connections: next,
      ...(activeConnectionId === id ? { activeConnectionId: next[0]?.id ?? null } : {}),
    });
  },

  select: (id) => set({ activeConnectionId: id }),

  reconnect: () => connectActive(),

  refreshIndices: async (conn) => {
    const c = conn ?? selectActive(get());
    if (!c || selectActive(get())?.id !== c.id) return;
    const startedAt = epoch;
    try {
      const [idx, al] = await Promise.all([
        esRequest({ connection: connectionInfo(c), method: "GET", path: "/_cat/indices?h=index&format=json" }),
        esRequest({ connection: connectionInfo(c), method: "GET", path: "/_cat/aliases?h=alias&format=json" }),
      ]);
      if (epoch !== startedAt || selectActive(get())?.id !== c.id) return;
      set({ indices: indexNamesFromCat(idx.status < 300 ? idx.body : null, al.status < 300 ? al.body : null) });
    } catch {
      /* keep the previous list */
    }
  },

  getFields: (rawIndexExpr, values) => {
    const c = selectActive(get());
    const sub = substitutePath(rawIndexExpr, values);
    if (!c || sub.missing.length) return Promise.resolve([]);
    const key = `${c.id}|${sub.result}`;
    const cached = fieldsCache.get(key);
    if (cached) return cached;
    const p: Promise<FieldInfo[]> = fetchFields(connectionInfo(c), sub.result).catch(() => {
      // Do not remember failures; the next completion retries.
      if (fieldsCache.get(key) === p) fieldsCache.delete(key);
      return [];
    });
    fieldsCache.set(key, p);
    return p;
  },

  clearFields: () => fieldsCache.clear(),
}));

function connectActive() {
  if (!hydrated) return;
  const startedAt = ++epoch;
  fieldsCache.clear();
  const active = selectActive(useConnectionsStore.getState());
  if (!active) {
    useConnectionsStore.setState({ status: { kind: "idle" }, indices: [] });
    return;
  }
  useConnectionsStore.setState({ status: { kind: "connecting" }, indices: [] });
  void connect(active, startedAt);
}

async function connect(c: Connection, startedAt: number) {
  const apply = (status: ConnStatus) => {
    if (epoch === startedAt) useConnectionsStore.setState({ status });
  };
  try {
    const res = await esRequest({ connection: connectionInfo(c), method: "GET", path: "/" });
    if (res.status >= 300) {
      apply({ kind: "error", message: `HTTP ${res.status} ${res.statusText}` });
      return;
    }
    const j = JSON.parse(res.body) as ClusterRootResponse;
    apply({ kind: "ok", info: { name: j.cluster_name ?? "cluster", version: j.version?.number ?? "?" } });
    void useConnectionsStore.getState().refreshIndices(c);
  } catch (e) {
    apply({ kind: "error", message: errorMessage(e) });
  }
}

// Whatever changes the active connection's identity (save, remove, select, loading) reconnects.
useConnectionsStore.subscribe((state) => {
  const key = identityKey(selectActive(state));
  if (key === lastKey) return;
  lastKey = key;
  connectActive();
});

const persistence = persisted(useConnectionsStore, {
  connections: [] as Connection[],
  activeConnectionId: null as string | null,
});

export async function hydrateConnections() {
  await persistence.hydrate();
  hydrated = true;
  connectActive();
}
