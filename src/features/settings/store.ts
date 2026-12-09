import { create } from "zustand";
import { persisted } from "@/platform/persist";
import { applyTheme } from "./theme";
import type { ThemeSetting } from "./types";

/** The backend's own default. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 120_000;
export const REQUEST_TIMEOUT_CHOICES = [0, 30_000, 60_000, DEFAULT_REQUEST_TIMEOUT_MS, 300_000];

interface SettingsState {
  theme: ThemeSetting;
  /** Milliseconds a request may take; 0 waits without limit. */
  requestTimeoutMs: number;
  /** Whether the app looks for a newer version when it starts. */
  checkForUpdates: boolean;
  setTheme(theme: ThemeSetting): void;
  setRequestTimeoutMs(ms: number): void;
  setCheckForUpdates(on: boolean): void;
}

export const useSettingsStore = create<SettingsState>()((set) => ({
  theme: "system",
  requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
  checkForUpdates: true,
  setTheme: (theme) => {
    applyTheme(theme);
    set({ theme });
  },
  setRequestTimeoutMs: (requestTimeoutMs) => set({ requestTimeoutMs }),
  setCheckForUpdates: (checkForUpdates) => set({ checkForUpdates }),
}));

const persistence = persisted(
  useSettingsStore,
  { theme: "system", requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS, checkForUpdates: true },
  {
    requestTimeoutMs: (stored) => (typeof stored === "number" ? stored : undefined),
    checkForUpdates: (stored) => (typeof stored === "boolean" ? stored : undefined),
  },
);

export async function hydrateSettings() {
  await persistence.hydrate();
  applyTheme(useSettingsStore.getState().theme);
}
