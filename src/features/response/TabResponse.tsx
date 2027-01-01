import { useEffect, useMemo, useRef, useState } from "react";
import { OutputPanel, type OutputPanelHandle } from "./OutputPanel";
import { HitsTable } from "./HitsTable";
import { formatBytes } from "@/core/text";
import { renderBlocks } from "./output";
import { hitsTableFromBody } from "./hits";
import { downloadInBrowser, responseFileName } from "./download";
import { notify } from "@/shared/notices";
import { useRunStore } from "@/features/run";
import { selectTabResults, useTabsStore } from "@/features/tabs";
import { isTauri, saveResponse } from "@/platform/backend";
import { PRETTY_LIMIT } from "./output";

type ResponseView = "json" | "table";

export function TabResponse({ tabId, active }: { tabId: string; active: boolean }) {
  const paneRef = useRef<HTMLDivElement>(null);
  const outputRef = useRef<OutputPanelHandle>(null);
  const blocks = useTabsStore(selectTabResults(tabId));
  const runningHere = useRunStore((s) => s.running && s.runningTabId === tabId);
  const output = useMemo(() => renderBlocks(blocks), [blocks]);
  const first = blocks[0];
  const table = useMemo(() => {
    if (blocks.length !== 1 || !first?.response) return null;
    if (first.response.body.length > PRETTY_LIMIT) return null;
    return hitsTableFromBody(first.response.body);
  }, [blocks, first]);
  const [view, setView] = useState<ResponseView>("json");
  const showTable = view === "table" && table !== null;
  const jsonActive = active && !showTable;
  const totalMs = blocks.reduce((a, b) => a + (b.response?.durationMs ?? 0), 0);
  const totalBytes = blocks.reduce((a, b) => a + (b.response?.sizeBytes ?? 0), 0);

  useEffect(() => {
    const el = paneRef.current;
    if (!el || !active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        if (!showTable) outputRef.current?.openSearch();
      }
    };
    el.addEventListener("keydown", onKeyDown);
    return () => el.removeEventListener("keydown", onKeyDown);
  }, [active, showTable]);

  const download = () => {
    if (!output.text) return;
    const name = responseFileName(blocks.length === 1 ? first?.path : undefined);
    if (!isTauri) {
      downloadInBrowser(name, output.text);
      notify("Response downloaded");
      return;
    }
    void saveResponse(name, output.text)
      .then((saved) => {
        if (saved) notify("Response downloaded");
      })
      .catch((e: unknown) => notify(e instanceof Error ? e.message : "Could not save the response"));
  };

  return (
    <div
      className={`response-tab${active ? "" : " inactive"}`}
      ref={paneRef}
      tabIndex={-1}
      aria-hidden={!active}
      inert={!active}
    >
      <div className="pane-header">
        <span className="title">Response</span>
        {runningHere && <span className="dot busy" />}
        {blocks.length === 1 && first?.response && (
          <>
            <span
              className={`badge ${first.response.status < 300 ? "badge-ok" : first.response.status < 500 ? "badge-warn" : "badge-err"}`}
            >
              {first.response.status} {first.response.statusText}
            </span>
            <span className="meta">{first.response.durationMs} ms</span>
            <span className="meta">{formatBytes(first.response.sizeBytes)}</span>
          </>
        )}
        {blocks.length === 1 && first?.error && (
          <span className={`badge ${first.stopped ? "badge-warn" : "badge-err"}`}>
            {first.stopped ? "STOPPED" : "ERROR"}
          </span>
        )}
        {output.truncated && <span className="badge badge-warn">truncated</span>}
        {blocks.length > 1 && (
          <>
            <span className="badge badge-muted">{blocks.length} requests</span>
            <span className="meta">{totalMs} ms</span>
            <span className="meta">{formatBytes(totalBytes)}</span>
          </>
        )}
        {table && (
          <div className="view-toggle" role="group" aria-label="Response view">
            <button
              type="button"
              className={`btn btn-sm${view === "json" ? " active" : ""}`}
              aria-pressed={view === "json"}
              onClick={() => setView("json")}
            >
              JSON
            </button>
            <button
              type="button"
              className={`btn btn-sm${view === "table" ? " active" : ""}`}
              aria-pressed={view === "table"}
              onClick={() => setView("table")}
            >
              Table
            </button>
          </div>
        )}
        <div className="spacer" />
        <button
          className="btn btn-sm"
          disabled={!output.text}
          onClick={() => void navigator.clipboard.writeText(output.text).then(() => notify("Response copied"))}
        >
          Copy
        </button>
        <button className="btn btn-sm" disabled={!output.text} onClick={download}>
          Download
        </button>
      </div>
      <div className="output-area">
        <div className={`response-layer${showTable ? " inactive" : ""}`} aria-hidden={showTable} inert={showTable}>
          <OutputPanel
            ref={outputRef}
            text={output.display}
            plain={output.plain}
            active={jsonActive}
            onNotice={notify}
          />
        </div>
        {table && (
          <div className={`response-layer${showTable ? "" : " inactive"}`} aria-hidden={!showTable} inert={!showTable}>
            <HitsTable table={table} />
          </div>
        )}
        {blocks.length === 0 && (
          <div className="empty">
            <div>Run a request to see the response here.</div>
            <div>
              <span className="kbd">⌘</span> + <span className="kbd">↩</span> runs the request at the cursor
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
