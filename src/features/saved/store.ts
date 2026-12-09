import { create } from "zustand";
import { persisted } from "@/platform/persist";
import { findByName, renameSavedQuery, upsertSavedQuery } from "./savedQueries";
import type { SavedQuery } from "./types";

interface SavedState {
  savedQueries: SavedQuery[];
  save(name: string, text: string): { replaced: boolean };
  rename(id: string, name: string): void;
  remove(id: string): void;
}

export const useSavedStore = create<SavedState>()((set, get) => ({
  savedQueries: [],
  save: (name, text) => {
    const replaced = !!findByName(get().savedQueries, name);
    set((s) => ({ savedQueries: upsertSavedQuery(s.savedQueries, name, text).list }));
    return { replaced };
  },
  rename: (id, name) => set((s) => ({ savedQueries: renameSavedQuery(s.savedQueries, id, name) })),
  remove: (id) => set((s) => ({ savedQueries: s.savedQueries.filter((q) => q.id !== id) })),
}));

const persistence = persisted(useSavedStore, { savedQueries: [] as SavedQuery[] });

export const hydrateSaved = () => persistence.hydrate();
