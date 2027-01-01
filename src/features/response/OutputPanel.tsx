import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Compartment, EditorState, type Extension, type Text } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, drawSelection, highlightActiveLine } from "@codemirror/view";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  foldAll,
  unfoldAll,
  foldedRanges,
  foldEffect,
} from "@codemirror/language";
import { openSearchPanel, search, searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { defaultKeymap } from "@codemirror/commands";
import { outputLanguage, bracketFolding, foldRangesAtDepth } from "@/core/language";
import { editorTheme, consoleHighlighting } from "@/core/editorTheme";
import { jsonPathAt } from "./jsonPath";

export interface OutputPanelHandle {
  openSearch(): void;
}

interface Props {
  text: string;
  plain: boolean;
  /** Hidden panels stay mounted so their scroll position is kept. */
  active?: boolean;
  onNotice?: (message: string) => void;
}

const FOLD_LEVELS = [1, 2, 3];
const PATH_DELAY_MS = 60;

/** Folds every container at `level` (1: only top-level keys stay open). */
function foldToLevel(view: EditorView, level: number) {
  unfoldAll(view);
  const ranges = foldRangesAtDepth(view.state.doc, level);
  if (ranges.length) view.dispatch({ effects: ranges.map((r) => foldEffect.of(r)) });
  return true;
}

function toggleFoldAll(view: EditorView) {
  let hasFolds = false;
  foldedRanges(view.state).between(0, view.state.doc.length, () => {
    hasFolds = true;
    return false;
  });
  return hasFolds ? unfoldAll(view) : foldAll(view);
}

function openAndFocusSearch(view: EditorView) {
  openSearchPanel(view);
  const input = view.dom.querySelector<HTMLInputElement>(".cm-panel.cm-search input[main-field]");
  if (input && view.root.activeElement !== input) {
    input.focus();
    input.select();
  }
  return true;
}

export const OutputPanel = forwardRef<OutputPanelHandle, Props>(function OutputPanel(
  { text, plain, active = true, onNotice },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const langCompartment = useRef(new Compartment());
  const [path, setPath] = useState<string | null>(null);
  const plainRef = useRef(plain);
  const pathTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The document as a string, kept per document so cursor moves do not rebuild it. */
  const docText = useRef<{ doc: Text; text: string } | null>(null);

  const languageExt = (isPlain: boolean): Extension =>
    isPlain ? [] : [outputLanguage, bracketFolding, consoleHighlighting, EditorView.lineWrapping];

  useEffect(() => {
    if (!hostRef.current) return;
    const updatePath = (view: EditorView) => {
      if (pathTimer.current) clearTimeout(pathTimer.current);
      pathTimer.current = setTimeout(() => {
        const { doc, selection } = view.state;
        if (docText.current?.doc !== doc) docText.current = { doc, text: doc.toString() };
        setPath(plainRef.current ? null : jsonPathAt(docText.current.text, selection.main.head));
      }, PATH_DELAY_MS);
    };
    const levelKeys = FOLD_LEVELS.map((level) => ({
      key: `Alt-${level}`,
      run: (v: EditorView) => !plainRef.current && foldToLevel(v, level),
    }));
    const view = new EditorView({
      state: EditorState.create({
        doc: text,
        extensions: [
          lineNumbers(),
          foldGutter(),
          drawSelection(),
          highlightActiveLine(),
          bracketMatching(),
          search({ top: true }),
          highlightSelectionMatches(),
          langCompartment.current.of(languageExt(plain)),
          editorTheme,
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          EditorView.contentAttributes.of({ tabindex: "0" }),
          keymap.of([
            { key: "Mod-Alt-l", run: toggleFoldAll },
            ...levelKeys,
            { key: "Alt-0", run: unfoldAll },
            { key: "Mod-f", run: openAndFocusSearch, scope: "editor search-panel" },
            ...searchKeymap,
            ...foldKeymap,
            ...defaultKeymap,
          ]),
          EditorView.updateListener.of((u) => {
            if (u.selectionSet || u.docChanged) updatePath(u.view);
          }),
        ],
      }),
      parent: hostRef.current,
    });
    viewRef.current = view;
    const onScrollMouseDown = (e: MouseEvent) => {
      if (e.target === view.scrollDOM) {
        e.preventDefault();
        view.focus();
      }
    };
    view.scrollDOM.addEventListener("mousedown", onScrollMouseDown);
    return () => {
      view.scrollDOM.removeEventListener("mousedown", onScrollMouseDown);
      if (pathTimer.current) clearTimeout(pathTimer.current);
      view.destroy();
      viewRef.current = null;
    };
    // The view is created once; later text and mode changes go through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    plainRef.current = plain;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      effects: langCompartment.current.reconfigure(languageExt(plain)),
      selection: { anchor: 0 },
      scrollIntoView: false,
    });
    view.scrollDOM.scrollTop = 0;
    view.scrollDOM.scrollLeft = 0;
  }, [text, plain]);

  useEffect(() => {
    if (active) viewRef.current?.requestMeasure();
  }, [active]);

  useImperativeHandle(
    ref,
    () => ({
      openSearch: () => {
        if (viewRef.current) openAndFocusSearch(viewRef.current);
      },
    }),
    [],
  );

  const onView = (command: (view: EditorView) => unknown) => {
    if (viewRef.current) command(viewRef.current);
  };

  return (
    <>
      <div className="output-host" ref={hostRef} />
      {!plain && text && (
        <div className="output-footer">
          <span className={`output-path${path ? "" : " hint"}`} title={path || undefined}>
            {path || "Click a value to see its path"}
          </span>
          {path && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Copy path"
              title="Copy path"
              onClick={() => void navigator.clipboard.writeText(path).then(() => onNotice?.("Path copied"))}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="9" y="9" width="12" height="12" rx="2" />
                <path d="M5 15V5a2 2 0 0 1 2-2h10" />
              </svg>
            </button>
          )}
          <div className="spacer" />
          <span className="fold-label">Fold</span>
          {FOLD_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              className="fold-btn"
              title={`Fold to level ${level} (⌥${level})`}
              onClick={() => onView((v) => foldToLevel(v, level))}
            >
              {level}
            </button>
          ))}
          <button type="button" className="fold-btn" title="Unfold all (⌥0)" onClick={() => onView(unfoldAll)}>
            Unfold
          </button>
        </div>
      )}
    </>
  );
});
