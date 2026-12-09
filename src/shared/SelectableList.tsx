import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

interface Props<T extends { id: string }> {
  items: T[];
  searchLabel: string;
  /** Keep it a stable function so filtering stays memoized. */
  searchText: (item: T) => string;
  /** Shown when there are no items at all. */
  empty: ReactNode;
  focusSearch: boolean;
  rowClassName?: string;
  renderRow: (item: T) => ReactNode;
  renderSelected: (item: T) => ReactNode;
  onApply: (item: T) => void;
}

export function SelectableList<T extends { id: string }>(p: Props<T>) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(p.items[0]?.id ?? null);

  const searchRef = useRef<HTMLInputElement>(null);
  const { focusSearch } = p;
  useEffect(() => {
    if (focusSearch) searchRef.current?.focus();
  }, [focusSearch]);

  const { items, searchText } = p;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((it) => searchText(it).toLowerCase().includes(q)) : items;
  }, [items, searchText, query]);

  const selected = items.find((it) => it.id === selectedId) ?? null;

  return (
    <>
      <div className="drawer-search">
        <input
          ref={searchRef}
          className="input"
          placeholder={`${p.searchLabel}…`}
          aria-label={p.searchLabel}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="history-list">
        {items.length === 0 ? (
          <div className="hint list-empty">{p.empty}</div>
        ) : (
          filtered.length === 0 && <div className="hint list-empty">No matches.</div>
        )}
        {filtered.map((it) => (
          <button
            type="button"
            key={it.id}
            className={`history-item${p.rowClassName ? ` ${p.rowClassName}` : ""}${it.id === selectedId ? " selected" : ""}`}
            aria-pressed={it.id === selectedId}
            title="Double-click or press Enter twice to add to the editor"
            onClick={() => (it.id === selectedId ? undefined : setSelectedId(it.id))}
            onDoubleClick={() => p.onApply(it)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && it.id === selectedId) {
                e.preventDefault();
                p.onApply(it);
              }
            }}
          >
            {p.renderRow(it)}
          </button>
        ))}
      </div>
      {selected && <div className="history-preview">{p.renderSelected(selected)}</div>}
    </>
  );
}
