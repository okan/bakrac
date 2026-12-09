import { createContext, useContext, useRef, type ReactNode, type RefObject } from "react";
import type { ConsoleEditorHandle } from "./ConsoleEditor";

const EditorHandleContext = createContext<RefObject<ConsoleEditorHandle | null> | null>(null);

export function EditorHandleProvider({ children }: { children: ReactNode }) {
  const ref = useRef<ConsoleEditorHandle>(null);
  return <EditorHandleContext value={ref}>{children}</EditorHandleContext>;
}

export function useEditorHandle(): RefObject<ConsoleEditorHandle | null> {
  const ref = useContext(EditorHandleContext);
  if (!ref) throw new Error("useEditorHandle must be used inside EditorHandleProvider");
  return ref;
}
