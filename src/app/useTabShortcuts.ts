import { useEffect } from "react";
import { isTauri } from "@/platform/backend";
import { useTabsStore } from "@/features/tabs";
import { isModalOpen } from "./isModalOpen";

async function closeWindow() {
  if (!isTauri) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().close();
}

function closeActiveTab() {
  const state = useTabsStore.getState();
  // Until tabs are loaded, and if loading never finishes, Close still closes the window.
  if (!state.hydrated || state.editorTabs.length < 2) {
    void closeWindow();
    return;
  }
  state.requestClose(state.activeTabId);
}

function moveTab(dir: 1 | -1) {
  const state = useTabsStore.getState();
  const index = state.editorTabs.findIndex((tab) => tab.id === state.activeTabId);
  if (index < 0 || state.editorTabs.length < 2) return;
  const next = state.editorTabs[(index + dir + state.editorTabs.length) % state.editorTabs.length];
  state.setActive(next.id);
}

function tabAction(e: KeyboardEvent): (() => void) | undefined {
  if (e.defaultPrevented || e.isComposing || !(e.metaKey || e.ctrlKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  if (!e.shiftKey) {
    if (key === "t") return () => useTabsStore.getState().addTab();
    if (key === "w") return closeActiveTab;
    return;
  }
  if (e.code === "BracketLeft" || key === "{" || key === "[") return () => moveTab(-1);
  if (e.code === "BracketRight" || key === "}" || key === "]") return () => moveTab(1);
}

export function useTabShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = tabAction(e);
      if (!action) return;
      e.preventDefault();
      if (!isModalOpen()) action();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

/** Listens from the first render: the menu replaces Close before the stored tabs have loaded. */
export function useNativeClose() {
  useEffect(() => {
    if (!isTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      if (disposed) return;
      const stop = await listen("bakrac://close-requested", () => {
        if (!disposed && !isModalOpen()) closeActiveTab();
      });
      if (disposed) stop();
      else unlisten = stop;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
}
