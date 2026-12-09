import type { HistoryEntry } from "./types";
import { RequestPreview } from "@/shared/RequestPreview";
import { SelectableList } from "@/shared/SelectableList";

interface Props {
  history: HistoryEntry[];
  onApply: (entry: HistoryEntry) => void;
  onDelete: (id: string) => void;
  focusSearch?: boolean;
}

function timeAgo(ts: number) {
  const diff = Math.max(0, Date.now() - ts);
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}

const searchText = (h: HistoryEntry) => `${h.method} ${h.path} ${h.body} ${h.connectionName}`;

export function HistoryPanel({ history, onApply, onDelete, focusSearch = true }: Props) {
  return (
    <SelectableList
      items={history}
      searchLabel="Search history"
      searchText={searchText}
      empty="No requests yet."
      focusSearch={focusSearch}
      onApply={onApply}
      renderRow={(h) => (
        <>
          <span className="req">
            <span className="method">{h.method}</span>
            <span className="path">{h.path}</span>
            {h.environment === "production" && <span className="env-pill env-production">Production</span>}
            {h.status !== undefined && (
              <span className={`badge ${h.status < 300 ? "badge-ok" : h.status < 500 ? "badge-warn" : "badge-err"}`}>
                {h.status}
              </span>
            )}
          </span>
          <span className="sub">
            <span>{timeAgo(h.ts)}</span>
            <span>{h.connectionName}</span>
            {h.durationMs !== undefined && <span>{h.durationMs} ms</span>}
          </span>
        </>
      )}
      renderSelected={(h) => (
        <>
          <RequestPreview text={`${h.method} ${h.path}${h.body ? `\n${h.body}` : ""}`} />
          <div className="actions">
            <button className="btn btn-primary btn-sm" onClick={() => onApply(h)}>
              Add to editor
            </button>
            <button className="btn btn-sm btn-danger" onClick={() => onDelete(h.id)}>
              Remove
            </button>
          </div>
        </>
      )}
    />
  );
}
