import { create } from "zustand";

export type DrawerTab = "history" | "saved";

interface OverlayState {
  connections: boolean;
  variables: boolean;
  drawer: boolean;
  drawerTab: DrawerTab;
  saveDraft: { text: string; suggestedName: string } | null;
  set: (patch: Partial<Omit<OverlayState, "set">>) => void;
}

export const useOverlayStore = create<OverlayState>()((set) => ({
  connections: false,
  variables: false,
  drawer: false,
  drawerTab: "history",
  saveDraft: null,
  set: (patch) => set(patch),
}));
