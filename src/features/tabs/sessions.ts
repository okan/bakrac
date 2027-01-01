import type { EditorState } from "@codemirror/state";
import type { Diagnostic } from "@codemirror/lint";
import type { Text } from "@codemirror/state";

export interface EditorSession {
  state: EditorState;
  server: { doc: Text; diagnostics: Diagnostic[] } | null;
}

/** In-memory editor states, kept so each tab keeps its cursor and undo history. */
const sessions = new Map<string, EditorSession>();

export function saveSession(id: string, session: EditorSession) {
  sessions.set(id, session);
}

export function takeSession(id: string): EditorSession | undefined {
  return sessions.get(id);
}

export function dropSession(id: string) {
  sessions.delete(id);
}

export function clearSessions() {
  sessions.clear();
}
