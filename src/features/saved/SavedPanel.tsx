import { useEffect, useMemo, useRef, useState } from "react";
import type { SavedQuery } from "./types";
import { findByName, requestLines } from "./savedQueries";
import { RequestPreview } from "@/shared/RequestPreview";
import { SelectableList } from "@/shared/SelectableList";

interface Props {
  saved: SavedQuery[];
  onApply: (query: SavedQuery) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  focusSearch?: boolean;
}

const searchText = (s: SavedQuery) => `${s.name}\n${s.text}`;

export function SavedPanel({ saved, onApply, onRename, onDelete, focusSearch = true }: Props) {
  // Parsed once per change of the list, not on every keystroke in the search field.
  const lines = useMemo(() => new Map(saved.map((s) => [s.id, requestLines(s.text)])), [saved]);

  return (
    <SelectableList
      items={saved}
      searchLabel="Search saved requests"
      searchText={searchText}
      rowClassName="saved-item"
      empty={
        <>
          No saved requests yet. Press <span className="kbd">⌘</span> <span className="kbd">S</span> in the editor to
          save the request at the cursor.
        </>
      }
      focusSearch={focusSearch}
      onApply={onApply}
      renderRow={(s) => {
        const [first, ...rest] = lines.get(s.id) ?? [];
        return (
          <>
            <span className="name">{s.name}</span>
            {first && (
              <span className="req">
                <span className="method">{first.method}</span>
                <span className="path">{first.path}</span>
                {rest.length > 0 && <span className="badge badge-muted">+{rest.length}</span>}
              </span>
            )}
          </>
        );
      }}
      // Keyed by id so the rename and delete state start fresh for each selection.
      renderSelected={(s) => (
        <SavedDetails key={s.id} query={s} saved={saved} onApply={onApply} onRename={onRename} onDelete={onDelete} />
      )}
    />
  );
}

interface DetailsProps {
  query: SavedQuery;
  saved: SavedQuery[];
  onApply: (query: SavedQuery) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}

function SavedDetails({ query, saved, onApply, onRename, onDelete }: DetailsProps) {
  const [draftName, setDraftName] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const renaming = draftName !== null;
  const renameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!renaming) return;
    renameRef.current?.focus();
    renameRef.current?.select();
  }, [renaming]);

  useEffect(() => {
    if (!confirmDelete) return;
    const t = setTimeout(() => setConfirmDelete(false), 3000);
    return () => clearTimeout(t);
  }, [confirmDelete]);

  const duplicate = draftName !== null ? findByName(saved, draftName) : undefined;
  const renameError =
    draftName === null
      ? null
      : !draftName.trim()
        ? "Enter a name"
        : duplicate && duplicate.id !== query.id
          ? "Another saved request has this name"
          : null;
  const commitRename = () => {
    if (draftName === null || renameError) return;
    onRename(query.id, draftName);
    setDraftName(null);
  };

  return (
    <>
      {draftName !== null && (
        <div className="saved-rename">
          <input
            ref={renameRef}
            className="input"
            aria-label="New name"
            aria-invalid={!!renameError}
            value={draftName}
            maxLength={120}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitRename();
              } else if (e.key === "Escape") {
                // Cancel the rename without closing the drawer.
                e.stopPropagation();
                setDraftName(null);
              }
            }}
          />
          {renameError && <span className="saved-rename-error">{renameError}</span>}
        </div>
      )}
      <RequestPreview text={query.text} />
      <div className="actions">
        {renaming ? (
          <>
            <button className="btn btn-primary btn-sm" onClick={commitRename} disabled={!!renameError}>
              Save name
            </button>
            <button className="btn btn-sm" onClick={() => setDraftName(null)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            <button className="btn btn-primary btn-sm" onClick={() => onApply(query)}>
              Add to editor
            </button>
            <button
              className="btn btn-sm"
              onClick={() => {
                setConfirmDelete(false);
                setDraftName(query.name);
              }}
            >
              Rename
            </button>
            <button
              className={`btn btn-sm ${confirmDelete ? "btn-danger-solid" : "btn-danger"}`}
              onClick={() => {
                if (confirmDelete) onDelete(query.id);
                setConfirmDelete(!confirmDelete);
              }}
            >
              {confirmDelete ? "Click again to delete" : "Delete"}
            </button>
          </>
        )}
      </div>
    </>
  );
}
