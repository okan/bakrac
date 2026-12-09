import { useEffect, useId, useRef, useState } from "react";
import { useEscape } from "@/shared/useEscape";
import { useFocusTrap } from "@/shared/useFocusTrap";
import { confirmationPhrase, type ConfirmItem } from "./run";
import { type Connection, useConnectionsStore } from "@/features/connections";
import { useEditorHandle } from "@/features/editor";
import { useRunStore } from "./store";

export function ConfirmRunDialog() {
  const pending = useRunStore((s) => s.pending);
  return pending ? <Confirmation connection={pending.connection} items={pending.items} /> : null;
}

function Confirmation({ connection, items }: { connection: Connection; items: ConfirmItem[] }) {
  const editorRef = useEditorHandle();
  const connectionName = connection.name;
  const clusterName = useConnectionsStore((s) =>
    s.status.kind === "ok" && connection.id === s.activeConnectionId ? s.status.info.name : undefined,
  );
  const onConfirm = () => {
    useRunStore.getState().confirm();
    editorRef.current?.focus();
  };
  const onCancel = () => {
    useRunStore.getState().cancel();
    editorRef.current?.focus();
  };
  const expected = confirmationPhrase(items, clusterName, connectionName);
  const requireTyping = expected !== null;
  const [typed, setTyped] = useState("");
  const inputId = useId();
  const titleId = useId();
  const dialogRef = useFocusTrap<HTMLDivElement>();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const allowed = !requireTyping || typed === expected;
  // Default focus on Cancel (or the confirmation input) so a stray Enter never runs anything.
  useEffect(() => {
    (requireTyping ? inputRef.current : cancelRef.current)?.focus();
  }, [requireTyping]);

  useEscape(onCancel);

  const count = items.length;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div
        ref={dialogRef}
        className="modal modal-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (allowed) onConfirm();
          }}
        >
          <div id={titleId} className="modal-header danger">
            Run {count === 1 ? "a write request" : `${count} write requests`} on production?
          </div>
          <div className="modal-content">
            <div className="confirm-target">
              <span className="env-badge env-production">Production</span>
              <strong>{connectionName}</strong>
              {clusterName && <span className="meta">cluster {clusterName}</span>}
            </div>
            <ul className="confirm-list">
              {items.map((it, i) => (
                <li key={i} className={it.irreversible ? "irreversible" : undefined}>
                  <div className="confirm-line">
                    <span className="method">{it.method}</span>
                    <span className="path">{it.path}</span>
                    {it.irreversible && <span className="tag">cannot be undone</span>}
                  </div>
                  {it.reason && <div className="confirm-reason">{it.reason}</div>}
                </li>
              ))}
            </ul>
            {requireTyping && (
              <div className="field">
                <label htmlFor={inputId}>
                  Type <code className="inline">{expected}</code> to confirm
                </label>
                <input
                  id={inputId}
                  ref={inputRef}
                  className="input"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  spellCheck={false}
                  autoComplete="off"
                />
              </div>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" className="btn" ref={cancelRef} onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="btn btn-prod" disabled={!allowed}>
              {count === 1 ? "Run on production" : `Run ${count} on production`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
