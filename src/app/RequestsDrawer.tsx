import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useOverlayStore, type DrawerTab } from "./overlays";
import { useEscape } from "@/shared/useEscape";
import { useFocusTrap } from "@/shared/useFocusTrap";
import { editorText, useSavedStore, SavedPanel } from "@/features/saved";
import { useEditorHandle } from "@/features/editor";
import { useHistoryStore, HistoryPanel } from "@/features/history";

interface Props {
  onClose: () => void;
}

export function RequestsDrawer(p: Props) {
  const editorRef = useEditorHandle();
  const tab = useOverlayStore((s) => s.drawerTab);
  const history = useHistoryStore((s) => s.history);
  const saved = useSavedStore((s) => s.savedQueries);
  useEscape(p.onClose);
  const drawerRef = useFocusTrap<HTMLDivElement>();
  const id = useId();
  const tabs: Array<{ key: DrawerTab; label: string; count: number }> = [
    { key: "history", label: "History", count: history.length },
    { key: "saved", label: "Saved", count: saved.length },
  ];
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  /** The search field is focused when the drawer opens; after a tab switch focus stays on the tabs. */
  const [switched, setSwitched] = useState(false);
  const selectTab = (next: DrawerTab) => {
    if (next === tab) return;
    setSwitched(true);
    useOverlayStore.getState().set({ drawerTab: next });
  };

  /** Arrow keys, Home and End move between tabs, as in the ARIA tabs pattern. */
  const onTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const target =
      e.key === "ArrowRight"
        ? index + 1
        : e.key === "ArrowLeft"
          ? index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? tabs.length - 1
              : null;
    if (target === null) return;
    e.preventDefault();
    const next = (target + tabs.length) % tabs.length;
    selectTab(tabs[next].key);
    tabRefs.current[next]?.focus();
  };

  return (
    <>
      <div className="drawer-backdrop" role="presentation" onMouseDown={p.onClose} />
      <div ref={drawerRef} className="drawer" role="dialog" aria-modal="true" aria-label="Requests" tabIndex={-1}>
        <div className="drawer-header">
          <div className="drawer-tabs" role="tablist">
            {tabs.map((t, i) => (
              <button
                key={t.key}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`${id}-${t.key}`}
                aria-selected={tab === t.key}
                aria-controls={`${id}-panel`}
                tabIndex={tab === t.key ? 0 : -1}
                className={`drawer-tab${tab === t.key ? " active" : ""}`}
                onClick={() => selectTab(t.key)}
                onKeyDown={(e) => onTabKeyDown(e, i)}
              >
                {t.label} <span className="meta">{t.count}</span>
              </button>
            ))}
          </div>
          <div className="spacer" />
          {tab === "history" && (
            <button
              className="btn btn-ghost btn-sm btn-danger"
              onClick={() => useHistoryStore.getState().clear()}
              disabled={!history.length}
            >
              Clear
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={p.onClose}>
            Close
          </button>
        </div>
        <div className="drawer-panel" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`}>
          {tab === "history" ? (
            <HistoryPanel
              history={history}
              onApply={(h) => {
                editorRef.current?.insertRequest(`${h.method} ${h.path}${h.body ? `\n${h.body}` : ""}`);
                p.onClose();
              }}
              onDelete={(id) => useHistoryStore.getState().remove(id)}
              focusSearch={!switched}
            />
          ) : (
            <SavedPanel
              saved={saved}
              onApply={(q) => {
                editorRef.current?.insertRequest(editorText(q));
                p.onClose();
              }}
              onRename={(id, name) => useSavedStore.getState().rename(id, name)}
              onDelete={(id) => useSavedStore.getState().remove(id)}
              focusSearch={!switched}
            />
          )}
        </div>
      </div>
    </>
  );
}
