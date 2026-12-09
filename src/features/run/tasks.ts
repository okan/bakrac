import type { ConnectionInfo } from "@/platform/bindings/ConnectionInfo";
import { esRequest } from "@/platform/backend";

interface TaskInfo {
  cancellable?: boolean;
  parent_task_id?: string;
  headers?: Record<string, string>;
}

interface TasksResponse {
  nodes?: Record<string, { tasks?: Record<string, TaskInfo> }>;
}

const TASK_ID = /^[\w-]+:\d+$/;

export function cancellableTaskIds(body: string, opaqueId: string): string[] {
  let parsed: TasksResponse;
  try {
    parsed = JSON.parse(body) as TasksResponse;
  } catch {
    return [];
  }
  const ids: string[] = [];
  for (const node of Object.values(parsed.nodes ?? {})) {
    for (const [id, task] of Object.entries(node.tasks ?? {})) {
      const ours = task.headers?.["X-Opaque-Id"] === opaqueId;
      if (ours && task.cancellable && !task.parent_task_id && TASK_ID.test(id)) ids.push(id);
    }
  }
  return ids;
}

/**
 * Closing the connection ends a search, but not e.g. a `_delete_by_query`, so what a stopped
 * request left running is cancelled here. Throws when the tasks cannot be listed.
 */
export async function cancelClusterTasks(connection: ConnectionInfo, opaqueId: string): Promise<number> {
  const list = await esRequest({ connection, method: "GET", path: "/_tasks" });
  if (list.status >= 300) throw new Error(`HTTP ${list.status} ${list.statusText} from GET _tasks`);
  const ids = cancellableTaskIds(list.body, opaqueId);
  const results = await Promise.all(
    ids.map((id) => esRequest({ connection, method: "POST", path: `/_tasks/${id}/_cancel` })),
  );
  return results.filter((r) => r.status < 300).length;
}
