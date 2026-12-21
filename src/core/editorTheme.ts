import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

/**
 * Colors come from CSS custom properties defined in styles/tokens.css so the editor
 * follows the app theme without being reconfigured.
 */
export const editorTheme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "13px",
    backgroundColor: "var(--editor-bg)",
    color: "var(--fg)",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "var(--mono)",
    lineHeight: "1.5",
  },
  ".cm-content": { padding: "8px 0", caretColor: "var(--fg)" },
  ".cm-gutters": {
    backgroundColor: "var(--editor-bg)",
    color: "var(--fg-muted)",
    border: "none",
  },
  ".cm-activeLineGutter": { backgroundColor: "var(--line-active)" },
  ".cm-activeLine": { backgroundColor: "var(--line-active)" },
  "&.cm-focused .cm-cursor": { borderLeftColor: "var(--fg)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "var(--selection) !important",
  },
  ".cm-matchingBracket": {
    backgroundColor: "var(--bracket-match)",
    outline: "1px solid var(--bracket-match-outline)",
  },
  ".cm-foldGutter .cm-gutterElement": { cursor: "pointer", padding: "0 4px" },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--bg-subtle)",
    border: "1px solid var(--border)",
    color: "var(--fg-muted)",
    margin: "0 4px",
    padding: "0 6px",
    borderRadius: "4px",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    color: "var(--fg)",
    borderRadius: "6px",
    boxShadow: "var(--shadow)",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": {
    fontFamily: "var(--mono)",
    fontSize: "12px",
    maxHeight: "260px",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": { padding: "3px 8px" },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--accent-soft)",
    color: "var(--fg)",
  },
  ".cm-completionLabel": { color: "var(--fg)" },
  ".cm-tooltip.cm-tooltip-lint": { padding: "0", overflow: "hidden" },
  ".cm-diagnostic": {
    padding: "6px 10px",
    fontFamily: "var(--sans)",
    fontSize: "12px",
    lineHeight: "1.45",
    maxWidth: "460px",
    whiteSpace: "pre-wrap",
    borderLeft: "3px solid var(--border)",
  },
  ".cm-diagnostic-error": { borderLeftColor: "var(--danger)" },
  ".cm-diagnostic-warning": { borderLeftColor: "var(--warn)" },
  ".cm-diagnosticSource": { color: "var(--fg-muted)", fontSize: "11px", opacity: "1" },
  ".cm-completionMatchedText": {
    textDecoration: "none",
    color: "var(--accent)",
    fontWeight: "600",
  },
  ".cm-completionDetail": { color: "var(--fg-muted)", marginLeft: "1em", fontStyle: "normal" },
  ".cm-completionIcon": { display: "none" },
  ".cm-panels": { backgroundColor: "var(--bg-elevated)", color: "var(--fg)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--border)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-panel.cm-search": {
    padding: "6px 28px 6px 10px",
    fontFamily: "var(--sans)",
    fontSize: "12px",
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "4px 6px",
    position: "relative",
  },
  ".cm-panel.cm-search br": { flexBasis: "100%", height: "0" },
  ".cm-panel.cm-search input, .cm-panel.cm-search button, .cm-panel.cm-search label": {
    margin: "0",
  },
  ".cm-panel.cm-search label": {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    color: "var(--fg-muted)",
    fontSize: "11.5px",
    whiteSpace: "nowrap",
    cursor: "pointer",
  },
  ".cm-panel.cm-search .cm-textfield": {
    backgroundColor: "var(--bg)",
    border: "1px solid var(--border)",
    borderRadius: "5px",
    color: "var(--fg)",
    fontFamily: "var(--mono)",
    fontSize: "12px",
    padding: "3px 7px",
    outline: "none",
  },
  ".cm-panel.cm-search .cm-textfield:focus": {
    borderColor: "var(--accent)",
    boxShadow: "0 0 0 2px var(--accent-soft)",
  },
  ".cm-panel.cm-search .cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--bg)",
    border: "1px solid var(--border)",
    borderRadius: "5px",
    color: "var(--fg)",
    fontFamily: "var(--sans)",
    fontSize: "11.5px",
    padding: "3px 8px",
    cursor: "pointer",
  },
  ".cm-panel.cm-search .cm-button:hover": {
    backgroundColor: "var(--accent-soft)",
    borderColor: "var(--accent)",
  },
  ".cm-panel.cm-search [name=close]": {
    position: "absolute",
    top: "6px",
    right: "8px",
    width: "20px",
    height: "20px",
    borderRadius: "4px",
    backgroundColor: "transparent",
    color: "var(--fg-muted)",
    cursor: "pointer",
    fontSize: "15px",
    lineHeight: "1",
  },
  ".cm-panel.cm-search [name=close]:hover": {
    backgroundColor: "var(--accent-soft)",
    color: "var(--fg)",
  },
  ".cm-searchMatch": { backgroundColor: "var(--search-match)" },
  ".cm-searchMatch.cm-searchMatch-selected": { backgroundColor: "var(--search-match-selected)" },
  ".cm-run-gutter": { width: "22px" },
  ".cm-variable, .cm-variable *": { color: "var(--tok-variable) !important", fontWeight: "600" },
  ".cm-variable": { backgroundColor: "var(--variable-bg)", borderRadius: "3px" },
  ".cm-variable-undefined": { textDecoration: "underline wavy var(--danger)", textUnderlineOffset: "3px" },
  ".cm-variable-tooltip": { padding: "4px 8px", fontFamily: "var(--mono)", fontSize: "12px" },
  ".cm-variable-tooltip .name": { color: "var(--tok-variable)", fontWeight: "600" },
  ".cm-variable-tooltip .value": { color: "var(--fg)" },
  ".cm-variable-tooltip .value.missing": { color: "var(--danger)", fontStyle: "italic" },
  ".cm-run-gutter .cm-gutterElement": { display: "flex", alignItems: "center", justifyContent: "center" },
});

/** Token colors; also used to color read-only request previews outside the editor. */
export const consoleHighlightStyle = HighlightStyle.define([
  { tag: t.keyword, color: "var(--tok-method)", fontWeight: "700" },
  { tag: t.url, color: "var(--tok-path)" },
  { tag: t.comment, color: "var(--tok-comment)", fontStyle: "italic" },
  { tag: t.propertyName, color: "var(--tok-key)" },
  { tag: t.string, color: "var(--tok-string)" },
  { tag: t.number, color: "var(--tok-number)" },
  { tag: t.bool, color: "var(--tok-bool)" },
  { tag: t.null, color: "var(--tok-null)" },
  { tag: t.bracket, color: "var(--tok-bracket)" },
  { tag: t.punctuation, color: "var(--tok-punct)" },
]);

export const consoleHighlighting = syntaxHighlighting(consoleHighlightStyle);
