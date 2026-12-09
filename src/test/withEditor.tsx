import { vi } from "vitest";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { EditorHandleProvider, useEditorHandle, type ConsoleEditorHandle } from "@/features/editor";

function fakeEditor() {
  return { insertRequest: vi.fn(), focus: vi.fn() };
}

function Attach({ handle }: { handle: ReturnType<typeof fakeEditor> }) {
  const ref = useEditorHandle();
  ref.current = handle as unknown as ConsoleEditorHandle;
  return null;
}

export function renderWithEditor(ui: ReactElement) {
  const editor = fakeEditor();
  render(
    <EditorHandleProvider>
      <Attach handle={editor} />
      {ui}
    </EditorHandleProvider>,
  );
  return editor;
}
