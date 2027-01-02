import { create } from "zustand";
import type { Text } from "@codemirror/state";
import { type Connection, selectActive, useConnectionsStore } from "@/features/connections";
import { type HistoryEntry, useHistoryStore } from "@/features/history";
import type { OutputBlock } from "./types";
import type { ParsedRequest } from "@/core/parser";
import { prepareRequests, productionConfirmation, type ConfirmItem, type PreparedRequest } from "./run";
import { sendPrepared } from "./execute";
import { serverErrorLocation, type ServerErrorLocation } from "@/features/editor";
import { isWriteRequest } from "@/core/endpoints";
import { resolveValues, useVariablesStore } from "@/features/variables";
import { useSettingsStore } from "@/features/settings";

type StartResult = "started" | "confirm" | "no-connection" | "busy";

interface PendingRun {
  connection: Connection;
  prepared: PreparedRequest[];
  items: ConfirmItem[];
  /** The document the batch was taken from; error positions are only marked while it is unchanged. */
  doc: Text | null;
  tabId: string;
}

export interface RunDiagnostics {
  errors: Array<{ request: ParsedRequest; location: ServerErrorLocation }>;
  doc: Text;
  tabId: string;
}

interface RunState {
  blocks: OutputBlock[];
  running: boolean;
  /** Tab that started the current run. */
  runningTabId: string | null;
  pending: PendingRun | null;
  serverErrors: RunDiagnostics | null;
  start: (reqs: ParsedRequest[], doc: Text | null, tabId?: string) => StartResult;
  confirm: () => void;
  cancel: () => void;
  /** Stops the running request; the ones after it are not sent. */
  stop: () => void;
}

let controller: AbortController | null = null;

export const useRunStore = create<RunState>()((set, get) => ({
  blocks: [],
  running: false,
  runningTabId: null,
  pending: null,
  serverErrors: null,

  start: (reqs, doc, tabId = "") => {
    const active = selectActive(useConnectionsStore.getState());
    if (!active) return "no-connection";
    if (get().running || get().pending) return "busy";
    const values = resolveValues(useVariablesStore.getState().variables, active.id);
    const prepared = prepareRequests(reqs, values);
    const items = productionConfirmation(prepared, active.environment);
    if (items) {
      set({ pending: { connection: active, prepared, items, doc, tabId } });
      return "confirm";
    }
    void execute(active, prepared, doc, tabId);
    return "started";
  },

  confirm: () => {
    const { pending } = get();
    if (!pending) return;
    set({ pending: null });
    void execute(pending.connection, pending.prepared, pending.doc, pending.tabId);
  },

  cancel: () => set({ pending: null }),

  stop: () => controller?.abort(),
}));

async function execute(conn: Connection, prepared: PreparedRequest[], doc: Text | null, tabId: string) {
  const run = useRunStore;
  run.setState({ running: true, runningTabId: tabId, blocks: [] });
  const own = new AbortController();
  controller = own;
  const results: OutputBlock[] = [];
  const entries: HistoryEntry[] = [];
  const errors: RunDiagnostics["errors"] = [];
  let touchedIndices = false;
  for (const p of prepared) {
    const { block, entry } = await sendPrepared(conn, p, own.signal, useSettingsStore.getState().requestTimeoutMs);
    if (entry) {
      entries.push(entry);
      if (isWriteRequest(p.method, p.path)) touchedIndices = true;
    }
    const location = block.response && block.response.status >= 400 ? serverErrorLocation(block.response.body) : null;
    if (location) errors.push({ request: p.original, location });
    results.push(block);
    run.setState({ blocks: [...results] });
  }
  controller = null;
  run.setState({ serverErrors: doc ? { errors, doc, tabId } : null });
  useHistoryStore.getState().push(entries.reverse());
  // Subscribers have handed the results to the tab and its editor.
  run.setState({ running: false, runningTabId: null, blocks: [], serverErrors: null });
  if (touchedIndices) {
    const connections = useConnectionsStore.getState();
    connections.clearFields();
    void connections.refreshIndices(conn);
  }
}
