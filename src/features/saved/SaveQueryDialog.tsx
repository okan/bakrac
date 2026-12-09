import { useEffect, useId, useMemo, useRef, useState } from "react";
import { findByName, requestLines } from "./savedQueries";
import { useEscape } from "@/shared/useEscape";
import { useFocusTrap } from "@/shared/useFocusTrap";
import { useSavedStore } from "./store";
import { notify } from "@/shared/notices";
import { RequestPreview } from "@/shared/RequestPreview";

interface Props {
  text: string;
  suggestedName: string;
  onClose: () => void;
}

export function SaveQueryDialog({ text, suggestedName, onClose }: Props) {
  const saved = useSavedStore((s) => s.savedQueries);
  const [name, setName] = useState(suggestedName);
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  useEscape(onClose);
  const dialogRef = useFocusTrap<HTMLDivElement>();

  const onSave = (name: string) => {
    const { replaced } = useSavedStore.getState().save(name, text);
    onClose();
    notify(`${replaced ? "Updated" : "Saved"} “${name.trim()}”`);
  };

  // Parsed once, not on every keystroke in the name field.
  const count = useMemo(() => requestLines(text).length, [text]);
  const existing = findByName(saved, name);
  const canSave = name.trim() !== "";

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className="modal modal-sm"
        role="dialog"
        aria-modal="true"
        aria-label="Save request"
        tabIndex={-1}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) onSave(name);
          }}
        >
          <div className="modal-header">Save {count === 1 ? "request" : `${count} requests`}</div>
          <div className="modal-content">
            <div className="field">
              <label htmlFor={inputId}>Name</label>
              <input
                id={inputId}
                ref={inputRef}
                className="input"
                value={name}
                maxLength={120}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => setName(e.target.value)}
              />
              {existing && <span className="hint">Replaces the saved request “{existing.name}”.</span>}
            </div>
            <RequestPreview text={text} className="save-preview" />
          </div>
          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={!canSave}>
              {existing ? "Replace" : "Save"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
