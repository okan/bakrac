import { useEffect, useMemo, useRef } from "react";
import { ConsoleEditor, useEditorHandle } from "@/features/editor";
import { toCurl, prepareRequests, useRunStore } from "@/features/run";
import { resolveValues, useVariablesStore } from "@/features/variables";
import { notify } from "@/shared/notices";
import { selectActive, useConnectionsStore } from "@/features/connections";
import { queueSessionErrors, saveSession, selectActiveTab, TabBar, takeSession, useTabsStore } from "@/features/tabs";
import type { ParsedRequest } from "@/core/parser";
import { useOverlayStore } from "./overlays";
import { saveActiveTabContent } from "./editorSaver";

const currentValues = () =>
  resolveValues(useVariablesStore.getState().variables, useConnectionsStore.getState().activeConnectionId);

export function ConsolePane() {
  const editorRef = useEditorHandle();
  const running = useRunStore((s) => s.running);
  const variables = useVariablesStore((s) => s.variables);
  const activeId = useConnectionsStore((s) => s.activeConnectionId);
  const variableValues = useMemo(() => resolveValues(variables, activeId), [variables, activeId]);
  const activeTab = useTabsStore(selectActiveTab);
  const shownTabId = useRef(activeTab.id);

  useEffect(() => {
    editorRef.current?.refreshVariables();
  }, [editorRef, variableValues]);

  useEffect(() => {
    if (shownTabId.current === activeTab.id) return;
    const editor = editorRef.current;
    if (!editor) return;
    const previousId = shownTabId.current;
    if (useTabsStore.getState().editorTabs.some((tab) => tab.id === previousId)) {
      const previous = editor.snapshot();
      if (previous) saveSession(previousId, previous);
    }
    const cached = takeSession(activeTab.id);
    if (cached) editor.restore(cached);
    else editor.loadDoc(activeTab.content);
    shownTabId.current = activeTab.id;
    const pending = cached?.pendingErrors;
    if (pending) editor.showServerErrors(pending.errors, pending.doc);
    // Keyboard tab changes keep focus on the tab so the next arrow still moves between tabs.
    if (!(document.activeElement instanceof HTMLElement && document.activeElement.closest('[role="tablist"]'))) {
      editor.focus();
    }
  }, [activeTab.id, activeTab.content, editorRef]);

  useEffect(
    () =>
      useRunStore.subscribe((s, prev) => {
        if (!s.serverErrors || s.serverErrors === prev.serverErrors) return;
        const { errors, doc, tabId } = s.serverErrors;
        if (tabId === shownTabId.current) {
          editorRef.current?.showServerErrors(errors, doc);
          return;
        }
        queueSessionErrors(s.serverErrors);
      }),
    [editorRef],
  );

  const runRequests = (reqs: ParsedRequest[]) => {
    const tabId = useTabsStore.getState().activeTabId;
    const result = useRunStore.getState().start(reqs, editorRef.current?.currentDoc() ?? null, tabId);
    if (result === "no-connection") {
      notify("Select a connection first");
      useOverlayStore.getState().set({ connections: true });
    }
  };

  const copyCurl = () => {
    const req = editorRef.current?.currentRequest();
    if (!req) return;
    const [p] = prepareRequests([req], currentValues());
    if (p.missing.length) {
      notify(`Undefined variable: ${p.missing.map((n) => "${" + n + "}").join(", ")}`);
      return;
    }
    const active = selectActive(useConnectionsStore.getState());
    void navigator.clipboard
      .writeText(toCurl({ ...req, path: p.path, body: p.body }, active))
      .then(() => notify("Copied as cURL"));
  };

  const openSave = () => {
    const draft = editorRef.current?.savableRequests();
    if (draft) useOverlayStore.getState().set({ saveDraft: draft });
    else notify("Place the cursor in a request to save it");
  };

  return (
    <>
      <TabBar />
      <div className="pane-header">
        <span className="title">Console</span>
        <div className="spacer" />
        <button className="btn btn-sm" onClick={copyCurl} title="Copy the request at the cursor as a cURL command">
          Copy as cURL
        </button>
        <button className="btn btn-sm" onClick={() => editorRef.current?.format()} title="Auto-indent (⌘I)">
          Format
        </button>
        <button className="btn btn-sm" onClick={openSave} title="Save the request at the cursor (⌘S)">
          Save
        </button>
        {running ? (
          <button
            className="btn btn-sm btn-danger-solid"
            onClick={() => useRunStore.getState().stop()}
            title="Stop the running request (Esc)"
          >
            ■ Stop
          </button>
        ) : (
          <button
            className="btn btn-sm btn-primary"
            onClick={() => {
              const reqs = editorRef.current?.selectedRequests() ?? [];
              if (reqs.length) runRequests(reqs);
            }}
            title="Run request (⌘↩)"
          >
            ▶ Run
          </button>
        )}
      </div>
      <ConsoleEditor
        ref={editorRef}
        initialDoc={activeTab.content}
        onChange={saveActiveTabContent}
        onRun={runRequests}
        onSave={openSave}
        getIndices={() => useConnectionsStore.getState().indices}
        getFields={(expr) => useConnectionsStore.getState().getFields(expr, currentValues())}
        onNotice={notify}
        getVariables={currentValues}
      />
    </>
  );
}
