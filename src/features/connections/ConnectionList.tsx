import type { Form } from "./connectionForm";
import type { Connection } from "./types";

interface Props {
  connections: Connection[];
  activeId: string | null;
  /** The status dot's class for the connection in use. */
  status: "" | "ok" | "err" | "busy";
  form: Form;
  changed: boolean;
  /** True while the dialog is asking a question and nothing else may respond. */
  inert: boolean;
  onPick: (c: Connection) => void;
  onNew: () => void;
}

/** The dot's colour in words, for those who cannot tell it by colour. */
const STATUS_WORDS = { ok: "Connected", err: "Connection failed", busy: "Connecting" } as const;

export function ConnectionList(p: Props) {
  const statusWords = p.status ? STATUS_WORDS[p.status] : undefined;
  return (
    <div className="conn-list" inert={p.inert}>
      <div className="conn-list-items">
        {p.connections.map((c) => {
          const selected = p.form.id === c.id;
          return (
            <button
              type="button"
              key={c.id}
              className={`conn-item${selected ? " selected" : ""}`}
              aria-pressed={selected}
              onClick={() => p.onPick(c)}
            >
              <span className="conn-item-line">
                <span className="conn-item-name">{c.name}</span>
                {c.environment === "production" && <span className="env-pill env-production">Production</span>}
                {c.environment === "test" && <span className="env-pill env-test">Test</span>}
                {c.id === p.activeId && (
                  <span className="conn-in-use" title={statusWords}>
                    <span className={`dot ${p.status}`} role={statusWords && "img"} aria-label={statusWords} />
                    In use
                  </span>
                )}
              </span>
              <span className="conn-item-line">
                <span className="url">{c.url}</span>
                {selected && p.changed && <span className="conn-unsaved">Unsaved</span>}
              </span>
            </button>
          );
        })}
        {p.form.isNew && (
          <div className="conn-item selected">
            <span className="conn-item-line">
              <span className="conn-item-name">{p.form.name || "New connection"}</span>
            </span>
            <span className="conn-item-line">
              <span className="url">{p.form.url}</span>
              <span className="conn-unsaved">Unsaved</span>
            </span>
          </div>
        )}
      </div>
      <div className="conn-list-footer">
        <button type="button" className="btn conn-new" onClick={p.onNew}>
          + New connection
        </button>
      </div>
    </div>
  );
}
