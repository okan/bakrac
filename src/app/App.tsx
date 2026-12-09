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
import { editorSaver } from "./editorSaver";
import { useFlushOnExit } from "./useFlushOnExit";
import { EditorHandleProvider, useEditorHandle } from "@/features/editor";
import { ResponsePane } from "@/features/response";
import { UpdateNotice } from "@/features/updates";
import { Toast } from "@/shared/Toast";

export default function App() {
  const [editorContent, setEditorContent] = useState<string | null>(null);
  // Listening from the first render, so ⌘Q is answered while the stored state is still loading.
  useFlushOnExit(editorSaver.flush);
  useEffect(() => {
    void boot().then((b) => setEditorContent(b.editorContent));
  }, []);
  useEffect(() => linkStores(), []);
  if (editorContent === null) return null;
  return (
    <EditorHandleProvider>
      <Shell initialDoc={editorContent} />
    </EditorHandleProvider>
  );
}

function Shell({ initialDoc }: { initialDoc: string }) {
  const editorRef = useEditorHandle();
  useStopOnEscape();

  const overlays = useOverlayStore();
  const { saveDraft, set: setOverlays } = overlays;

  return (
    <div className="app">
      <TopBar />
      <SplitPane left={<ConsolePane initialDoc={initialDoc} />} right={<ResponsePane />} />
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
      <UpdateNotice beforeRestart={editorSaver.flush} />
      <Toast />
    </div>
  );
}
