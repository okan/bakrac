import { persistTabs, useTabsStore } from "@/features/tabs";

let timer: ReturnType<typeof setTimeout> | null = null;

useTabsStore.subscribe((state, prev) => {
  if (state.editorTabs !== prev.editorTabs || state.activeTabId !== prev.activeTabId) editorSaver.save();
});

/** Debounced write of the console tabs; `flush` is used when the window is hidden or closed. */
export const editorSaver = {
  save() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void persistTabs();
    }, 100);
  },
  async flush() {
    if (timer) clearTimeout(timer);
    timer = null;
    await persistTabs();
  },
};

/** Writes the active editor text into the tab store, then schedules a save. */
export function saveActiveTabContent(content: string) {
  const { activeTabId } = useTabsStore.getState();
  useTabsStore.getState().setContent(activeTabId, content);
  editorSaver.save();
}
