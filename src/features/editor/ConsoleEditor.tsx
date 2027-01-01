import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { EditorState, Prec, RangeSet, StateField, type Extension, type Text } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  gutter,
  GutterMarker,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  foldAll,
  unfoldAll,
  indentUnit,
  foldedRanges,
} from "@codemirror/language";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { linter, setDiagnostics, forEachDiagnostic, type Diagnostic } from "@codemirror/lint";
import { consoleLanguage, bracketFolding } from "@/core/language";
import { editorTheme, consoleHighlighting } from "@/core/editorTheme";
import { createConsoleCompletion } from "./autocomplete";
import { requestAtPos, requestsInRange, type ParsedRequest } from "@/core/parser";
import { requestInsertion } from "./insert";
import { requestsField, getRequests } from "./requestsField";
import { isNdjsonPath } from "@/core/endpoints";
import { formatBody } from "@/core/format";
import { requestBelowComment, savableRequests } from "@/core/savable";
import { lintRequests } from "./lint";
import { bodyRange, type ServerErrorLocation } from "./serverError";
import type { FieldInfo } from "@/features/connections";
import type { VariableValues } from "@/core/placeholders";
import { variablesExtension, variablesChanged } from "./variablesExtension";

export interface EditorSnapshot {
  state: EditorState;
  server: { doc: Text; diagnostics: Diagnostic[] } | null;
}

export interface ConsoleEditorHandle {
  selectedRequests(): ParsedRequest[];
  currentRequest(): ParsedRequest | null;
  format(): void;
  insertRequest(text: string): void;
  savableRequests(): { text: string; suggestedName: string } | null;
  /** The document as it is now; later documents are different objects once anything changed. */
  currentDoc(): Text | null;
  /** Skipped when the document has changed since the requests ran on `doc`. */
  showServerErrors(errors: Array<{ request: ParsedRequest; location: ServerErrorLocation }>, doc: Text): void;
  snapshot(): EditorSnapshot | null;
  restore(snapshot: EditorSnapshot): void;
  loadDoc(doc: string): void;
  refreshVariables(): void;
  focus(): void;
}

interface Props {
  initialDoc: string;
  onChange: (doc: string) => void;
  onRun: (requests: ParsedRequest[]) => void;
  onSave: () => void;
  getIndices: () => string[];
  getFields: (indexExpr: string) => Promise<FieldInfo[]>;
  onNotice: (message: string) => void;
  getVariables: () => VariableValues;
}

const SERVER_SOURCE = "Elasticsearch";

/** One instance per editor; `eq` is structural so the gutter reuses its DOM. */
class RunMarker extends GutterMarker {
  constructor(private readonly run: (view: EditorView) => void) {
    super();
  }
  eq(other: GutterMarker) {
    return other instanceof RunMarker;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("span");
    el.className = "run-marker";
    el.title = "Run request (⌘↩)";
    el.textContent = "▶";
    el.onmousedown = (e) => {
      e.preventDefault();
      this.run(view);
    };
    return el;
  }
}

function runMarkerField(marker: RunMarker) {
  const compute = (state: EditorState) => {
    const cur = requestAtPos(getRequests(state), state.selection.main.head);
    if (!cur) return RangeSet.empty as RangeSet<GutterMarker>;
    return RangeSet.of<GutterMarker>([marker.range(state.doc.lineAt(cur.from).from)]);
  };
  return StateField.define<RangeSet<GutterMarker>>({
    create: compute,
    update: (value, tr) => (tr.docChanged || tr.selection ? compute(tr.state) : value),
  });
}

export const ConsoleEditor = forwardRef<ConsoleEditorHandle, Props>(function ConsoleEditor(
  { initialDoc, onChange, onRun, onSave, getIndices, getFields, onNotice, getVariables },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const extensionsRef = useRef<Extension[] | null>(null);
  // Latest callbacks for CodeMirror handlers; updated after each commit.
  const propsRef = useRef({ onChange, onRun, onSave, getIndices, getFields, onNotice, getVariables });
  useLayoutEffect(() => {
    propsRef.current = { onChange, onRun, onSave, getIndices, getFields, onNotice, getVariables };
  });
  /** Errors from the last run's responses, valid while the document they were found in is shown. */
  const serverErrorsRef = useRef<{ doc: Text; diagnostics: Diagnostic[] } | null>(null);

  const selectedRequests = (view: EditorView) => {
    const { from, to } = view.state.selection.main;
    return requestsInRange(getRequests(view.state), from, to);
  };

  const runSelected = (view: EditorView) => {
    const reqs = selectedRequests(view);
    if (reqs.length) propsRef.current.onRun(reqs);
    return true;
  };

  const formatSelected = (view: EditorView) => {
    const reqs = selectedRequests(view);
    let skippedForComments = 0;
    const changes = reqs
      .map((r) => {
        if (!r.body) return null;
        // Comment lines are stripped from `body`; rewriting the range would delete them.
        if (r.bodyHasComments) {
          skippedForComments++;
          return null;
        }
        const formatted = formatBody(r.body, isNdjsonPath(r.path));
        if (formatted === null || formatted === r.body) return null;
        return { from: r.bodyFrom, to: r.bodyTo, insert: formatted };
      })
      .filter((c): c is { from: number; to: number; insert: string } => c !== null);
    if (changes.length) view.dispatch({ changes, userEvent: "format" });
    if (skippedForComments) {
      propsRef.current.onNotice(
        skippedForComments === 1
          ? "Not formatted: the body contains comments"
          : `${skippedForComments} requests not formatted: their bodies contain comments`,
      );
    }
    return true;
  };

  const jumpRequest = (view: EditorView, dir: 1 | -1) => {
    const reqs = getRequests(view.state);
    if (!reqs.length) return false;
    const pos = view.state.selection.main.head;
    const cur = requestAtPos(reqs, pos);
    let target: ParsedRequest | undefined;
    if (dir === -1) {
      if (cur && pos > cur.from) target = cur;
      else target = [...reqs].reverse().find((r) => r.from < (cur ? cur.from : pos));
    } else {
      target = reqs.find((r) => r.from > (cur ? cur.from : pos));
    }
    if (!target) return false;
    view.dispatch({ selection: { anchor: target.from }, scrollIntoView: true });
    return true;
  };

  const toggleFoldAll = (view: EditorView) => {
    let hasFolds = false;
    foldedRanges(view.state).between(0, view.state.doc.length, () => {
      hasFolds = true;
      return false;
    });
    return hasFolds ? unfoldAll(view) : foldAll(view);
  };

  useEffect(() => {
    if (!hostRef.current) return;
    const runMarkers = runMarkerField(new RunMarker((view) => runSelected(view)));
    const runGutter = gutter({
      class: "cm-run-gutter",
      markers: (view) => view.state.field(runMarkers),
    });

    const extensions: Extension[] = [
      requestsField,
      runMarkers,
      lineNumbers(),
      runGutter,
      foldGutter(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      drawSelection(),
      dropCursor(),
      rectangularSelection(),
      crosshairCursor(),
      history(),
      bracketMatching(),
      closeBrackets(),
      highlightSelectionMatches(),
      indentUnit.of("  "),
      consoleLanguage,
      bracketFolding,
      consoleHighlighting,
      editorTheme,
      variablesExtension(() => propsRef.current.getVariables()),
      // A run's server errors are kept while the text is unchanged, so a lint
      // pass that was already scheduled does not wipe them.
      linter(
        async (view) => {
          const doc = view.state.doc;
          const found = await lintRequests(
            getRequests(view.state),
            (from, to) => doc.sliceString(from, to),
            (expr) => propsRef.current.getFields(expr),
          );
          const server = serverErrorsRef.current;
          return server?.doc === doc ? [...found, ...server.diagnostics] : found;
        },
        { delay: 500 },
      ),
      autocompletion({
        override: [
          createConsoleCompletion({
            getIndices: () => propsRef.current.getIndices(),
            getFields: (expr) => propsRef.current.getFields(expr),
            getVariables: () => propsRef.current.getVariables(),
          }),
        ],
        activateOnTyping: true,
        maxRenderedOptions: 100,
        icons: false,
      }),
      Prec.highest(
        keymap.of([
          { key: "Mod-Enter", run: runSelected },
          { key: "Mod-i", run: formatSelected },
          {
            key: "Mod-s",
            run: () => {
              propsRef.current.onSave();
              return true;
            },
          },
          { key: "Mod-ArrowUp", run: (v) => jumpRequest(v, -1) },
          { key: "Mod-ArrowDown", run: (v) => jumpRequest(v, 1) },
          { key: "Mod-Alt-l", run: toggleFoldAll },
        ]),
      ),
      keymap.of([
        ...closeBracketsKeymap,
        ...completionKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...defaultKeymap,
        indentWithTab,
      ]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) propsRef.current.onChange(u.state.doc.toString());
      }),
    ];

    extensionsRef.current = extensions;
    const view = new EditorView({
      state: EditorState.create({ doc: initialDoc, extensions }),
      parent: hostRef.current,
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
      extensionsRef.current = null;
    };
    // The editor owns its document after mount; initialDoc is only read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(ref, () => ({
    selectedRequests: () => (viewRef.current ? selectedRequests(viewRef.current) : []),
    currentRequest: () => {
      const v = viewRef.current;
      if (!v) return null;
      return requestAtPos(getRequests(v.state), v.state.selection.main.head);
    },
    format: () => {
      if (viewRef.current) formatSelected(viewRef.current);
    },
    insertRequest: (text) => {
      const v = viewRef.current;
      if (!v) return;
      const cur = requestAtPos(getRequests(v.state), v.state.selection.main.head);
      const docLen = v.state.doc.length;
      const at = cur ? cur.to : docLen;
      const { insert, cursor } = requestInsertion(
        text,
        v.state.doc.sliceString(Math.max(0, at - 1), at),
        v.state.doc.sliceString(at, at + 2),
      );
      v.dispatch({
        changes: { from: at, insert },
        selection: { anchor: at + cursor },
        scrollIntoView: true,
      });
      v.focus();
    },
    savableRequests: () => {
      const v = viewRef.current;
      if (!v) return null;
      const doc = v.state.doc.toString();
      const { from, to } = v.state.selection.main;
      // On a request's name comment, save the request below it rather than the one before.
      const below = from === to ? requestBelowComment(doc, getRequests(v.state), from) : null;
      return savableRequests(doc, below ? [below] : selectedRequests(v));
    },
    currentDoc: () => viewRef.current?.state.doc ?? null,
    showServerErrors: (errors, doc) => {
      const v = viewRef.current;
      if (!v || v.state.doc !== doc) return;
      const kept: Diagnostic[] = [];
      forEachDiagnostic(v.state, (d, from, to) => {
        if (d.source !== SERVER_SOURCE) kept.push({ ...d, from, to });
      });
      const added = errors.flatMap(({ request, location }): Diagnostic[] => {
        const range = bodyRange(doc, request, location.line, location.col);
        return range ? [{ ...range, severity: "error", source: SERVER_SOURCE, message: location.message }] : [];
      });
      serverErrorsRef.current = { doc, diagnostics: added };
      v.dispatch(setDiagnostics(v.state, [...kept, ...added]));
    },
    snapshot: () => {
      const v = viewRef.current;
      return v ? { state: v.state, server: serverErrorsRef.current } : null;
    },
    restore: (snapshot) => {
      const v = viewRef.current;
      if (!v) return;
      serverErrorsRef.current = snapshot.server;
      v.setState(snapshot.state);
    },
    loadDoc: (doc) => {
      const v = viewRef.current;
      const extensions = extensionsRef.current;
      if (!v || !extensions) return;
      serverErrorsRef.current = null;
      v.setState(EditorState.create({ doc, extensions }));
    },
    refreshVariables: () => viewRef.current?.dispatch({ effects: variablesChanged.of(null) }),
    focus: () => viewRef.current?.focus(),
  }));

  return <div className="editor-host" ref={hostRef} />;
});
