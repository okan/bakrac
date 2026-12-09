import { isTauri } from "./backend";

/** A feed that never answers would otherwise leave a check waiting for good. */
const CHECK_TIMEOUT_MS = 30_000;

/**
 * Only the installed app can replace itself. In a browser there is nothing to replace, and under
 * `tauri dev` the program is not inside an app bundle, so an update would be unpacked over the build folder.
 */
export const updatesSupported = isTauri && !import.meta.env.DEV;

export interface AvailableUpdate {
  version: string;
  /** Downloads and installs it. `onProgress` gets the share that has arrived, once the size is known. */
  install(onProgress: (fraction: number) => void): Promise<void>;
}

/**
 * The newer version that the release feed offers, if there is one. The feed's address and the key its
 * downloads are verified with are in `src-tauri/tauri.conf.json`.
 */
export async function findUpdate(): Promise<AvailableUpdate | null> {
  if (!updatesSupported) return null;
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check({ timeout: CHECK_TIMEOUT_MS });
  if (!update) return null;
  return {
    version: update.version,
    install: async (onProgress) => {
      let size = 0;
      let received = 0;
      await update.downloadAndInstall((e) => {
        if (e.event === "Started") size = e.data.contentLength ?? 0;
        if (e.event === "Progress" && size > 0) onProgress((received += e.data.chunkLength) / size);
      });
    },
  };
}

/** Starts the installed version in place of the running one. */
export async function restartApp(): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("restart_now");
}

/** Opens the page of that release in the browser; the backend builds the address. */
export async function openReleaseNotes(version: string): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("open_release_notes", { version });
}
