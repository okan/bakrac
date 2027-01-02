import { useShallow } from "zustand/react/shallow";
import { TabResponse } from "./TabResponse";
import { useTabsStore } from "@/features/tabs";

export function ResponsePane() {
  const tabIds = useTabsStore(useShallow((s) => s.editorTabs.map((tab) => tab.id)));
  const activeTabId = useTabsStore((s) => s.activeTabId);
  return (
    <div className="response-pane">
      {tabIds.map((id) => (
        <TabResponse key={id} tabId={id} active={id === activeTabId} />
      ))}
    </div>
  );
}
