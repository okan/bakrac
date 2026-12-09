import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { type Connection, selectActive, useConnectionsStore } from "@/features/connections";
import type { Variable } from "./types";
import { VARIABLE_NAME } from "@/core/placeholders";
import { applyVariableEdits, type VariableEdit } from "./variables";
import { useEscape } from "@/shared/useEscape";
import { useFocusTrap } from "@/shared/useFocusTrap";
import { useVariablesStore } from "./store";
import { notify } from "@/shared/notices";

interface Props {
  onClose: () => void;
}

type Row = VariableEdit;

function toRows(variables: Variable[], active: Connection | null): Row[] {
  return variables.map((v) => ({
    id: v.id,
    name: v.name,
    value: v.value,
    override: (active && v.overrides?.[active.id]) ?? "",
  }));
}

const isBlank = (r: Row) => !r.name.trim() && !r.value && !r.override;

export function VariablesDialog({ onClose }: Props) {
  const variables = useVariablesStore((s) => s.variables);
  const active = useConnectionsStore(selectActive);
  const initial = useMemo(() => toRows(variables, active), [variables, active]);
  const [rows, setRows] = useState<Row[]>(initial);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const nameRefs = useRef(new Map<string, HTMLInputElement>());
  const gridRef = useRef<HTMLDivElement>(null);
  const keepEditingRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useFocusTrap<HTMLDivElement>();

  useEffect(() => {
    if (focusId) nameRefs.current.get(focusId)?.focus();
  }, [focusId]);

  const kept = rows.filter((r) => !isBlank(r));
  const errors = useMemo(() => {
    const out = new Map<string, string>();
    const seen = new Set<string>();
    for (const r of kept) {
      const name = r.name.trim();
      if (!name) out.set(r.id, "Name is required");
      else if (!VARIABLE_NAME.test(name)) out.set(r.id, "Use letters, digits, _ . - and start with a letter or _");
      else if (seen.has(name)) out.set(r.id, `"${name}" is already defined above`);
      seen.add(name);
    }
    return out;
  }, [kept]);

  const dirty = JSON.stringify(kept) !== JSON.stringify(initial.filter((r) => !isBlank(r)));
  const canSave = dirty && errors.size === 0;
  const overrideCount = kept.filter((r) => r.override).length;

  const update = (id: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const addRow = () => {
    const id = crypto.randomUUID();
    setRows((rs) => [...rs, { id, name: "", value: "", override: "" }]);
    setFocusId(id);
  };
  const removeRow = (id: string) => setRows((rs) => rs.filter((r) => r.id !== id));

  const save = () => {
    if (!canSave) return;
    useVariablesStore.getState().setVariables(applyVariableEdits(variables, kept, active?.id ?? null));
    onClose();
    notify("Variables saved");
  };

  const requestClose = () => {
    if (dirty) setConfirmDiscard(true);
    else onClose();
  };
  useEscape(() => (confirmDiscard ? setConfirmDiscard(false) : requestClose()));
  useEffect(() => {
    if (confirmDiscard) keepEditingRef.current?.focus();
  }, [confirmDiscard]);

  const onFieldKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (e.metaKey || e.ctrlKey) {
      save();
      return;
    }
    const inputs = Array.from(gridRef.current?.querySelectorAll("input") ?? []);
    const next = inputs[inputs.indexOf(e.currentTarget) + 1];
    if (next) next.focus();
    else addRow();
  };

  const activeEnvironment = active?.environment ?? "local";

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && requestClose()}
    >
      <div
        ref={dialogRef}
        className="modal modal-md vars-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Variables"
        tabIndex={-1}
      >
        <div className="vars-header">
          <div>
            <div className="vars-title">Variables</div>
            <div className="vars-subtitle">
              Write <code className="inline">{"${name}"}</code> in a path or body and it is replaced when the request
              runs.
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={requestClose} aria-label="Close" title="Close (Esc)">
            ✕
          </button>
        </div>

        <div className="vars-body">
          {rows.length === 0 ? (
            <div className="vars-empty">
              <div className="vars-empty-title">No variables yet</div>
              <div className="vars-empty-text">Define a value once and reuse it across requests and connections.</div>
              <pre className="vars-example">
                <span className="tok-method">GET</span> /<span className="tok-var">{"${index}"}</span>/_search
              </pre>
              <button type="button" className="btn btn-primary" onClick={addRow}>
                Add your first variable
              </button>
            </div>
          ) : (
            <>
              <div className={`vars-grid${active ? "" : " no-override"}`} ref={gridRef}>
                <div className="vars-col-head">Name</div>
                <div className="vars-col-head">Default value</div>
                {active && (
                  <div className="vars-col-head">
                    <span className={`conn-chip env-${activeEnvironment}`}>{active.name}</span>
                    <span className="vars-col-note">overrides default</span>
                  </div>
                )}
                <div />
                {rows.map((r) => {
                  const error = errors.get(r.id);
                  return (
                    <div className="vars-row" key={r.id}>
                      <label className={`name-field${error ? " invalid" : ""}`}>
                        <span className="affix">{"${"}</span>
                        {/* The hidden copy of the text sizes the input so "}" hugs the name. */}
                        <span className="autosize" data-value={r.name || "name"}>
                          <input
                            size={1}
                            ref={(el) => {
                              if (el) nameRefs.current.set(r.id, el);
                              else nameRefs.current.delete(r.id);
                            }}
                            value={r.name}
                            placeholder="name"
                            spellCheck={false}
                            autoComplete="off"
                            aria-invalid={!!error}
                            onChange={(e) => update(r.id, { name: e.target.value })}
                            onKeyDown={onFieldKeyDown}
                          />
                        </span>
                        <span className="affix">{"}"}</span>
                      </label>
                      <input
                        className="input mono"
                        value={r.value}
                        placeholder="value"
                        spellCheck={false}
                        autoComplete="off"
                        onChange={(e) => update(r.id, { value: e.target.value })}
                        onKeyDown={onFieldKeyDown}
                      />
                      {active && (
                        <input
                          className={`input mono${r.override ? " overridden" : ""}`}
                          value={r.override}
                          placeholder={r.value ? `default: ${r.value}` : "uses default"}
                          spellCheck={false}
                          autoComplete="off"
                          onChange={(e) => update(r.id, { override: e.target.value })}
                          onKeyDown={onFieldKeyDown}
                        />
                      )}
                      <button
                        type="button"
                        className="icon-btn danger"
                        onClick={() => removeRow(r.id)}
                        aria-label={`Remove ${r.name || "variable"}`}
                        title="Remove"
                      >
                        ✕
                      </button>
                      {error && <div className="vars-error">{error}</div>}
                    </div>
                  );
                })}
              </div>
              <button type="button" className="vars-add" onClick={addRow}>
                + Add variable
              </button>
            </>
          )}

          <details className="vars-help">
            <summary>How values are inserted</summary>
            <ul>
              <li>
                <code className="inline">{'"size": "${size}"'}</code> with <code className="inline">10</code> sends{" "}
                <code className="inline">{'"size": 10'}</code>. Numbers, booleans, objects and arrays keep their JSON
                type.
              </li>
              <li>
                <code className="inline">{'"logs-${env}-*"'}</code> inserts the value inside the string, escaped for
                JSON.
              </li>
              <li>
                <code className="inline">{"$${name}"}</code> sends the literal text{" "}
                <code className="inline">{"${name}"}</code>. Placeholders in comments are ignored.
              </li>
              <li>A request that uses an undefined variable is not sent.</li>
            </ul>
          </details>
        </div>

        {confirmDiscard ? (
          <div className="modal-footer discard">
            <span className="vars-discard-text">Discard your unsaved changes?</span>
            <div className="spacer" />
            <button type="button" className="btn" ref={keepEditingRef} onClick={() => setConfirmDiscard(false)}>
              Keep editing
            </button>
            <button type="button" className="btn btn-danger-solid" onClick={onClose}>
              Discard
            </button>
          </div>
        ) : (
          <div className="modal-footer">
            <span className="vars-summary">
              {kept.length === 0
                ? "No variables"
                : `${kept.length} variable${kept.length === 1 ? "" : "s"}${active && overrideCount ? ` · ${overrideCount} overridden on ${active.name}` : ""}`}
            </span>
            <div className="spacer" />
            <span className="vars-shortcut">
              <span className="kbd">↩</span> next field · <span className="kbd">⌘</span>
              <span className="kbd">↩</span> save
            </span>
            <button type="button" className="btn" onClick={requestClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={save} disabled={!canSave}>
              Save
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
