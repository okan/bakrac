import { useEffect } from "react";
import { isTauri } from "@/platform/backend";
import { useTabsStore } from "@/features/tabs";

async function closeWindow() {
  if (!isTauri) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().close();
}

function closeActiveTab() {
  const state = useTabsStore.getState();
  if (state.editorTabs.length < 2) {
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

export function useTabShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (!e.shiftKey && key === "t") {
        e.preventDefault();
        useTabsStore.getState().addTab();
        return;
      }
      if (!e.shiftKey && key === "w") {
        e.preventDefault();
        closeActiveTab();
        return;
      }
      if (e.shiftKey && (e.code === "BracketLeft" || key === "{" || key === "[")) {
        e.preventDefault();
        moveTab(-1);
        return;
      }
      if (e.shiftKey && (e.code === "BracketRight" || key === "}" || key === "]")) {
        e.preventDefault();
        moveTab(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!isTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("bakrac://close-requested", () => closeActiveTab()).then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      }),
    );
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
}
