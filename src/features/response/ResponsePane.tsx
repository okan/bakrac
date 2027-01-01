import { TabResponse } from "./TabResponse";
import { useTabsStore } from "@/features/tabs";

export function ResponsePane() {
  const tabs = useTabsStore((s) => s.editorTabs);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  return (
    <div className="response-pane">
      {tabs.map((tab) => (
        <TabResponse key={tab.id} tabId={tab.id} active={tab.id === activeTabId} />
      ))}
    </div>
  );
}
