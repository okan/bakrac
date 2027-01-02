import { create } from "zustand";
import { readKey, saveKey } from "@/platform/storage";
import { useRunStore, type OutputBlock } from "@/features/run";
import { tabHasContent } from "./content";
import { DEFAULT_EDITOR_CONTENT, UNTITLED_TAB } from "./defaults";
import { sanitizeActiveTabId, sanitizeTabs } from "./sanitize";
import { clearSessions, dropSession } from "./sessions";
import type { EditorTab, TabResults } from "./types";

interface TabsState {
  hydrated: boolean;
  editorTabs: EditorTab[];
  activeTabId: string;
  /** Last response of each tab. Not persisted. */
  resultsByTab: TabResults;
  /** Tab waiting for close confirmation. Not persisted. */
  pendingCloseId: string | null;
  hydrateFrom(tabs: EditorTab[], activeTabId: string): void;
  setActive(id: string): void;
  setContent(id: string, content: string): void;
  addTab(): string;
  requestClose(id: string): void;
  confirmClose(): string | null;
  cancelClose(): void;
  closeTab(id: string): string | null;
  renameTab(id: string, title: string): void;
  setResults(id: string, blocks: OutputBlock[]): void;
}

export function newTab(content = ""): EditorTab {
  return {
    id: crypto.randomUUID(),
    title: UNTITLED_TAB,
    titleLocked: false,
    content,
  };
}

export function tabsFromLegacy(content: string | undefined): EditorTab[] {
  return [newTab(content ?? DEFAULT_EDITOR_CONTENT)];
}

const initial = tabsFromLegacy(DEFAULT_EDITOR_CONTENT);

export const useTabsStore = create<TabsState>()((set, get) => ({
  hydrated: false,
  editorTabs: initial,
  activeTabId: initial[0].id,
  resultsByTab: {},
  pendingCloseId: null,

  hydrateFrom: (editorTabs, activeTabId) => {
    clearSessions();
    set({ hydrated: true, editorTabs, activeTabId, resultsByTab: {}, pendingCloseId: null });
  },

  setActive: (id) => {
    if (!get().editorTabs.some((tab) => tab.id === id)) return;
    set({ activeTabId: id });
  },

  setContent: (id, content) => {
    const { editorTabs } = get();
    const index = editorTabs.findIndex((tab) => tab.id === id);
    if (index < 0 || editorTabs[index].content === content) return;
    const next = [...editorTabs];
    next[index] = { ...editorTabs[index], content };
    set({ editorTabs: next });
  },

  addTab: () => {
    const tab = newTab("");
    set((s) => ({ editorTabs: [...s.editorTabs, tab], activeTabId: tab.id }));
    return tab.id;
  },

  requestClose: (id) => {
    const { editorTabs, pendingCloseId } = get();
    if (pendingCloseId || editorTabs.length < 2) return;
    const tab = editorTabs.find((item) => item.id === id);
    if (!tab) return;
    if (tabHasContent(tab.content) || useRunStore.getState().runningTabId === id) {
      set({ pendingCloseId: id });
      return;
    }
    get().closeTab(id);
  },

  confirmClose: () => {
    const id = get().pendingCloseId;
    if (!id) return null;
    set({ pendingCloseId: null });
    return get().closeTab(id);
  },

  cancelClose: () => set({ pendingCloseId: null }),

  closeTab: (id) => {
    const { editorTabs, activeTabId, resultsByTab, pendingCloseId } = get();
    if (editorTabs.length < 2) return null;
    const index = editorTabs.findIndex((tab) => tab.id === id);
    if (index < 0) return null;
    const next = editorTabs.filter((tab) => tab.id !== id);
    const fallback = next[Math.min(index, next.length - 1)];
    const rest = { ...resultsByTab };
    delete rest[id];
    const run = useRunStore.getState();
    if (run.runningTabId === id) run.stop();
    if (run.pending?.tabId === id) run.cancel();
    dropSession(id);
    set({
      editorTabs: next,
      activeTabId: activeTabId === id ? fallback.id : activeTabId,
      resultsByTab: rest,
      pendingCloseId: pendingCloseId === id ? null : pendingCloseId,
    });
    return activeTabId === id ? fallback.id : activeTabId;
  },

  renameTab: (id, title) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    set((s) => ({
      editorTabs: s.editorTabs.map((tab) => (tab.id === id ? { ...tab, title: trimmed, titleLocked: true } : tab)),
    }));
  },

  setResults: (id, blocks) => {
    const { editorTabs, resultsByTab } = get();
    if (!editorTabs.some((tab) => tab.id === id)) return;
    set({ resultsByTab: { ...resultsByTab, [id]: blocks } });
  },
}));

export async function hydrateTabs() {
  const [storedTabs, storedActive, legacy] = await Promise.all([
    readKey<unknown>("editorTabs"),
    readKey<unknown>("activeTabId"),
    readKey<unknown>("editorContent"),
  ]);
  const restored = sanitizeTabs(storedTabs);
  const tabs = restored ?? tabsFromLegacy(typeof legacy === "string" ? legacy : undefined);
  const activeTabId = sanitizeActiveTabId(storedActive, tabs);
  useTabsStore.getState().hydrateFrom(tabs, activeTabId);
  if (!restored && typeof legacy === "string") {
    // Keep the old key as a fallback if the migration cannot be saved.
    await persistTabs().catch((error: unknown) => console.warn("Could not migrate the editor text", error));
  }
}

export async function persistTabs() {
  const { hydrated, editorTabs, activeTabId } = useTabsStore.getState();
  if (!hydrated) return;
  await Promise.all([saveKey("editorTabs", editorTabs), saveKey("activeTabId", activeTabId)]);
}

export function selectActiveTab(s: Pick<TabsState, "editorTabs" | "activeTabId">): EditorTab {
  return s.editorTabs.find((tab) => tab.id === s.activeTabId) ?? s.editorTabs[0];
}

const NO_RESULTS: OutputBlock[] = [];

export function selectActiveResults(s: Pick<TabsState, "resultsByTab" | "activeTabId">): OutputBlock[] {
  return selectTabResults(s.activeTabId)(s);
}

export function selectTabResults(tabId: string) {
  return (s: Pick<TabsState, "resultsByTab">): OutputBlock[] => s.resultsByTab[tabId] ?? NO_RESULTS;
}
