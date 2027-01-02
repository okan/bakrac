import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useRunStore } from "@/features/run";
import { useTabsStore } from "./store";
import { tabDisplayTitle } from "./title";

export function TabBar() {
  const tabs = useTabsStore((s) => s.editorTabs);
  const activeTabId = useTabsStore((s) => s.activeTabId);
  const runningTabId = useRunStore((s) => s.runningTabId);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tabItemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const tabCount = useRef(tabs.length);

  useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);

  useEffect(() => {
    const index = tabs.findIndex((tab) => tab.id === activeTabId);
    const button = tabRefs.current[index];
    tabItemRefs.current[index]?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
    if (tabs.length < tabCount.current) button?.focus();
    tabCount.current = tabs.length;
  }, [activeTabId, tabs]);

  const startRename = (id: string, title: string) => {
    setRenaming(id);
    setDraft(title);
  };

  const commitRename = () => {
    if (!renaming) return;
    useTabsStore.getState().renameTab(renaming, draft);
    setRenaming(null);
  };

  const onTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === "F2") {
      e.preventDefault();
      startRename(tabs[index].id, tabDisplayTitle(tabs[index], index));
      return;
    }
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
    useTabsStore.getState().setActive(tabs[next].id);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className="tab-bar">
      <div className="tab-list" role="tablist" aria-label="Console tabs">
        {tabs.map((tab, i) => {
          const active = tab.id === activeTabId;
          const title = tabDisplayTitle(tab, i);
          return (
            <div
              key={tab.id}
              ref={(el) => {
                tabItemRefs.current[i] = el;
              }}
              className={`tab${active ? " active" : ""}`}
            >
              {renaming === tab.id ? (
                <input
                  ref={inputRef}
                  className="tab-rename"
                  aria-label="Tab name"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitRename();
                    }
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setRenaming(null);
                    }
                  }}
                />
              ) : (
                <button
                  ref={(el) => {
                    tabRefs.current[i] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  className="tab-btn"
                  title={title}
                  onClick={() => useTabsStore.getState().setActive(tab.id)}
                  onDoubleClick={() => startRename(tab.id, title)}
                  onKeyDown={(e) => onTabKeyDown(e, i)}
                >
                  {runningTabId === tab.id && <span className="dot busy" aria-hidden />}
                  <span className="tab-title">{title}</span>
                </button>
              )}
              {tabs.length > 1 && (
                <button
                  type="button"
                  className="tab-close"
                  aria-label={`Close ${title}`}
                  onClick={() => useTabsStore.getState().requestClose(tab.id)}
                >
                  <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
                    <path d="M1.2 1.2 L6.8 6.8 M6.8 1.2 L1.2 6.8" />
                  </svg>
                </button>
              )}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="tab-add"
        aria-label="New tab"
        title="New tab (⌘T)"
        onClick={() => useTabsStore.getState().addTab()}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M5 1.4 V8.6 M1.4 5 H8.6" />
        </svg>
      </button>
    </div>
  );
}
