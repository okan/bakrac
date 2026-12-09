import { create } from "zustand";
import { persisted } from "@/platform/persist";
import type { HistoryEntry } from "./types";

export const MAX_HISTORY = 500;

interface HistoryState {
  history: HistoryEntry[];
  push(entries: HistoryEntry[]): void;
  remove(id: string): void;
  clear(): void;
}

export const useHistoryStore = create<HistoryState>()((set) => ({
  history: [],
  push: (entries) => set((s) => ({ history: [...entries, ...s.history].slice(0, MAX_HISTORY) })),
  remove: (id) => set((s) => ({ history: s.history.filter((h) => h.id !== id) })),
  clear: () => set({ history: [] }),
}));

const persistence = persisted(useHistoryStore, { history: [] as HistoryEntry[] });

export const hydrateHistory = () => persistence.hydrate();
