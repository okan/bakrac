import type { EditorState, Text } from "@codemirror/state";
import type { Diagnostic } from "@codemirror/lint";
import type { RunDiagnostics } from "@/features/run";

export interface EditorSession {
  state: EditorState;
  server: { doc: Text; diagnostics: Diagnostic[] } | null;
  pendingErrors?: RunDiagnostics;
}

/** In-memory editor states, kept so each tab keeps its cursor and undo history. */
const sessions = new Map<string, EditorSession>();

export function saveSession(id: string, session: EditorSession) {
  sessions.set(id, session);
}

/** Background diagnostics live only as long as the matching inactive editor. */
export function queueSessionErrors(diagnostics: RunDiagnostics) {
  const session = sessions.get(diagnostics.tabId);
  if (session?.state.doc === diagnostics.doc) session.pendingErrors = diagnostics;
}

export function takeSession(id: string): EditorSession | undefined {
  const session = sessions.get(id);
  sessions.delete(id);
  return session;
}

export function dropSession(id: string) {
  sessions.delete(id);
}

export function clearSessions() {
  sessions.clear();
}
