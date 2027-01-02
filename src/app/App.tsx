import { useEffect, useState } from "react";
import { SplitPane } from "@/shared/SplitPane";
import { TopBar } from "./TopBar";
import { ConnectionsDialog } from "@/features/connections";
import { RequestsDrawer } from "./RequestsDrawer";
import { SaveQueryDialog } from "@/features/saved";
import { VariablesDialog } from "@/features/variables";
import { ConfirmRunDialog } from "@/features/run";
import { boot } from "./boot";
import { ConsolePane } from "./ConsolePane";
import { linkStores } from "./links";
import { useOverlayStore } from "./overlays";
import { useStopOnEscape } from "./useStopOnEscape";
import { useNativeClose, useTabShortcuts } from "./useTabShortcuts";
import { flushEditorTabs } from "./editorSaver";
import { useFlushOnExit } from "./useFlushOnExit";
import { EditorHandleProvider, useEditorHandle } from "@/features/editor";
import { ResponsePane } from "@/features/response";
import { ConfirmCloseDialog } from "@/features/tabs";
import { UpdateNotice } from "@/features/updates";
import { Toast } from "@/shared/Toast";

export default function App() {
  const [ready, setReady] = useState(false);
  // Listening from the first render, so ⌘Q and Close are answered while the stored state is still loading.
  useFlushOnExit(flushEditorTabs);
  useNativeClose();
  useEffect(() => {
    void boot().then(() => setReady(true));
  }, []);
  useEffect(() => linkStores(), []);
  if (!ready) return null;
  return (
    <EditorHandleProvider>
      <Shell />
    </EditorHandleProvider>
  );
}

function Shell() {
  const editorRef = useEditorHandle();
  useStopOnEscape();
  useTabShortcuts();

  const overlays = useOverlayStore();
  const { saveDraft, set: setOverlays } = overlays;

  return (
    <div className="app">
      <TopBar />
      <SplitPane left={<ConsolePane />} right={<ResponsePane />} />
      {overlays.connections && <ConnectionsDialog onClose={() => setOverlays({ connections: false })} />}
      {overlays.drawer && <RequestsDrawer onClose={() => setOverlays({ drawer: false })} />}
      {saveDraft && (
        <SaveQueryDialog
          text={saveDraft.text}
          suggestedName={saveDraft.suggestedName}
          onClose={() => {
            setOverlays({ saveDraft: null });
            editorRef.current?.focus();
          }}
        />
      )}
      {overlays.variables && <VariablesDialog onClose={() => setOverlays({ variables: false })} />}
      <ConfirmRunDialog />
      <ConfirmCloseDialog />
      <UpdateNotice beforeRestart={flushEditorTabs} />
      <Toast />
    </div>
  );
}
