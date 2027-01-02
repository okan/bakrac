import { useEffect, useId, useRef } from "react";
import { useEscape } from "@/shared/useEscape";
import { useFocusTrap } from "@/shared/useFocusTrap";
import { useRunStore } from "@/features/run";
import { tabHasContent } from "./content";
import { useTabsStore } from "./store";
import { tabDisplayTitle } from "./title";

export function ConfirmCloseDialog() {
  const pendingCloseId = useTabsStore((s) => s.pendingCloseId);
  return pendingCloseId ? <Confirmation id={pendingCloseId} /> : null;
}

function Confirmation({ id }: { id: string }) {
  const tabs = useTabsStore((s) => s.editorTabs);
  const running = useRunStore((s) => s.runningTabId === id);
  const index = tabs.findIndex((tab) => tab.id === id);
  const tab = tabs[index];
  const titleId = useId();
  const detailId = useId();
  const dialogRef = useFocusTrap<HTMLDivElement>();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const title = tab ? tabDisplayTitle(tab, index) : "this tab";

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  const onCancel = () => useTabsStore.getState().cancelClose();
  const onConfirm = () => useTabsStore.getState().confirmClose();
  useEscape(onCancel);

  if (!tab) return null;
  const hasContent = tabHasContent(tab.content);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div
        ref={dialogRef}
        className="modal tab-close-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={detailId}
        tabIndex={-1}
      >
        <div id={titleId} className="tab-close-dialog-title">
          Close {title}?
        </div>
        <div id={detailId} className="tab-close-dialog-detail">
          {hasContent && "The text in this tab will be discarded. "}
          {!hasContent && !running && "The request has finished. Closing this tab will discard its response."}
          {running && "Bakrac will try to stop the request. It may still run on the cluster."}
        </div>
        <div className="tab-close-dialog-actions">
          <button type="button" className="btn" ref={cancelRef} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-danger-solid" onClick={onConfirm}>
            {running ? "Stop and close" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
