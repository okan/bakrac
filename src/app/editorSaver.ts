import { persistTabs, useTabsStore } from "@/features/tabs";

let timer: ReturnType<typeof setTimeout> | null = null;
let writing = Promise.resolve();

useTabsStore.subscribe((state, prev) => {
  if (!state.hydrated || !prev.hydrated) return;
  if (state.editorTabs === prev.editorTabs && state.activeTabId === prev.activeTabId) return;
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(() => {
    void flushEditorTabs().catch((error: unknown) => console.warn("Could not save console tabs", error));
  }, 100);
});

/** Exit must also wait for a write that the debounce timer already started. */
export function flushEditorTabs() {
  if (timer === null) return writing;
  clearTimeout(timer);
  timer = null;
  writing = writing.then(persistTabs, persistTabs);
  return writing;
}

/** Writes the active editor text into the tab store, then schedules a save. */
export function saveActiveTabContent(content: string) {
  const tabs = useTabsStore.getState();
  tabs.setContent(tabs.activeTabId, content);
}
