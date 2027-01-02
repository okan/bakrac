import { hydrateConnections } from "@/features/connections";
import { hydrateHistory } from "@/features/history";
import { hydrateSaved } from "@/features/saved";
import { hydrateSettings, useSettingsStore } from "@/features/settings";
import { hydrateTabs } from "@/features/tabs";
import { useUpdatesStore } from "@/features/updates";
import { hydrateVariables } from "@/features/variables";

let booting: Promise<void> | null = null;

/** Calls made while it is loading share that one load, so StrictMode's second mount neither loads nor connects again. */
export function boot(): Promise<void> {
  booting ??= load().finally(() => {
    booting = null;
  });
  return booting;
}

async function load(): Promise<void> {
  await Promise.all([hydrateSettings(), hydrateVariables(), hydrateSaved(), hydrateHistory(), hydrateTabs()]);
  await hydrateConnections();
  // Not awaited: the feed may be slow or out of reach, and the app does not wait for it.
  if (useSettingsStore.getState().checkForUpdates) void useUpdatesStore.getState().check({ quiet: true });
}
