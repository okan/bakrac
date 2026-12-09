import { type Connection, connectionInfo } from "@/features/connections";
import type { HistoryEntry } from "@/features/history";
import type { OutputBlock } from "./types";
import { esRequest } from "@/platform/backend";
import { cancelClusterTasks } from "./tasks";
import type { PreparedRequest } from "./run";

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function sendPrepared(
  conn: Connection,
  p: PreparedRequest,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<{ block: OutputBlock; entry?: HistoryEntry }> {
  const block: OutputBlock = { method: p.method, path: p.path };
  if (signal.aborted) return { block: { ...block, stopped: true, error: "Not sent: an earlier request was stopped" } };
  if (p.missing.length) {
    const names = p.missing.map((n) => "${" + n + "}").join(", ");
    return { block: { ...block, error: `Not sent: undefined variable${p.missing.length > 1 ? "s" : ""} ${names}` } };
  }
  const base = {
    connectionId: conn.id,
    connectionName: conn.name,
    environment: conn.environment,
    method: p.method,
    path: p.original.path,
    body: p.original.body,
  };
  const requestId = crypto.randomUUID();
  try {
    const res = await esRequest({
      connection: connectionInfo(conn),
      method: p.method,
      path: p.path,
      body: p.body || undefined,
      requestId,
      timeoutMs,
      signal,
    });
    return {
      block: { ...block, response: res },
      entry: { id: crypto.randomUUID(), ts: Date.now(), ...base, status: res.status, durationMs: res.durationMs },
    };
  } catch (e) {
    const error = signal.aborted ? await stoppedMessage(conn, requestId) : withTimeoutNote(e, p.method);
    return {
      block: { ...block, error, stopped: signal.aborted },
      entry: { id: crypto.randomUUID(), ts: Date.now(), ...base },
    };
  }
}

async function stoppedMessage(conn: Connection, requestId: string): Promise<string> {
  try {
    const n = await cancelClusterTasks(connectionInfo(conn), requestId);
    if (n === 0) return "Stopped.";
    return n === 1
      ? "Stopped. Its task on the cluster was cancelled too."
      : `Stopped. Its ${n} tasks on the cluster were cancelled too.`;
  } catch (e) {
    return `Stopped. Whether it still runs on the cluster could not be checked: ${errorMessage(e)}`;
  }
}

/** A timeout only stops the waiting; a write may go on running on the cluster. */
function withTimeoutNote(e: unknown, method: string): string {
  const message = errorMessage(e);
  const write = method !== "GET" && method !== "HEAD";
  return write && (e as { kind?: unknown } | null)?.kind === "timeout"
    ? `${message}. The cluster may still be running it.`
    : message;
}
