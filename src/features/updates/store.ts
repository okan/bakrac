import { create } from "zustand";
import { type AvailableUpdate, findUpdate, restartApp } from "@/platform/updater";

export type UpdateStatus =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "current" }
  | { kind: "checkFailed"; message: string }
  | { kind: "available"; update: AvailableUpdate }
  /** `progress` is the share of the download that has arrived, null until its size is known. */
  | { kind: "installing"; update: AvailableUpdate; progress: number | null }
  | { kind: "installFailed"; update: AvailableUpdate; message: string };

interface UpdatesState {
  status: UpdateStatus;
  /** Looks for a newer version. A quiet check shows nothing unless it finds one. */
  check(options?: { quiet?: boolean }): Promise<void>;
  /** Installs the update on offer and restarts into it; `beforeRestart` saves what would be lost. */
  install(beforeRestart: () => Promise<void>): Promise<void>;
  dismiss(): void;
}

// The plugin rejects with plain text, not with an Error.
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useUpdatesStore = create<UpdatesState>()((set, get) => ({
  status: { kind: "idle" },

  check: async ({ quiet = false } = {}) => {
    const { kind } = get().status;
    if (kind === "checking" || kind === "installing") return;
    if (!quiet) set({ status: { kind: "checking" } });
    try {
      const update = await findUpdate();
      if (update) set({ status: { kind: "available", update } });
      else if (!quiet) set({ status: { kind: "current" } });
    } catch (e) {
      if (!quiet) set({ status: { kind: "checkFailed", message: messageOf(e) } });
    }
  },

  install: async (beforeRestart) => {
    const { status } = get();
    if (status.kind !== "available" && status.kind !== "installFailed") return;
    const { update } = status;
    set({ status: { kind: "installing", update, progress: null } });
    try {
      await update.install((progress) => set({ status: { kind: "installing", update, progress } }));
      await beforeRestart();
      await restartApp();
    } catch (e) {
      set({ status: { kind: "installFailed", update, message: messageOf(e) } });
    }
  },

  dismiss: () => {
    if (get().status.kind !== "installing") set({ status: { kind: "idle" } });
  },
}));
