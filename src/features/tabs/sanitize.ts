import type { EditorTab } from "./types";

const isTab = (value: unknown): value is EditorTab => {
  if (typeof value !== "object" || value === null) return false;
  const tab = value as Partial<EditorTab>;
  return (
    typeof tab.id === "string" &&
    tab.id !== "" &&
    typeof tab.title === "string" &&
    typeof tab.titleLocked === "boolean" &&
    typeof tab.content === "string"
  );
};

/** Drops damaged entries. An empty or unreadable list is treated as missing. */
export function sanitizeTabs(stored: unknown): EditorTab[] | undefined {
  if (!Array.isArray(stored)) return undefined;
  const tabs = stored.filter(isTab);
  if (!tabs.length) return undefined;
  const seen = new Set<string>();
  return tabs.filter((tab) => {
    if (seen.has(tab.id)) return false;
    seen.add(tab.id);
    return true;
  });
}

export function sanitizeActiveTabId(stored: unknown, tabs: EditorTab[]): string {
  return typeof stored === "string" && tabs.some((tab) => tab.id === stored) ? stored : tabs[0].id;
}
