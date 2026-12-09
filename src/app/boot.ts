import { readKey } from "@/platform/storage";
import { hydrateConnections } from "@/features/connections";
import { hydrateHistory } from "@/features/history";
import { hydrateSaved } from "@/features/saved";
import { hydrateSettings, useSettingsStore } from "@/features/settings";
import { useUpdatesStore } from "@/features/updates";
import { hydrateVariables } from "@/features/variables";

const DEFAULT_EDITOR_CONTENT = `# Welcome to Bakrac

GET /

GET _cat/indices?v

GET _search
{
  "query": {
    "match_all": {}
  }
}
`;

let booting: Promise<{ editorContent: string }> | null = null;

/** Calls made while it is loading share that one load, so StrictMode's second mount neither loads nor connects again. */
export function boot(): Promise<{ editorContent: string }> {
  booting ??= load().finally(() => {
    booting = null;
  });
  return booting;
}

async function load(): Promise<{ editorContent: string }> {
  const [editorContent] = await Promise.all([
    readKey<string>("editorContent"),
    hydrateSettings(),
    hydrateVariables(),
    hydrateSaved(),
    hydrateHistory(),
  ]);
  await hydrateConnections();
  // Not awaited: the feed may be slow or out of reach, and the app does not wait for it.
  if (useSettingsStore.getState().checkForUpdates) void useUpdatesStore.getState().check({ quiet: true });
  return { editorContent: editorContent ?? DEFAULT_EDITOR_CONTENT };
}
