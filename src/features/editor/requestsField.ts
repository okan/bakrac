import { StateField, type EditorState } from "@codemirror/state";
import { parseRequests, type ParsedRequest } from "@/core/parser";

export const requestsField = StateField.define<ParsedRequest[]>({
  create: (state) => parseRequests(state.doc.toString()),
  update: (value, tr) => (tr.docChanged ? parseRequests(tr.state.doc.toString()) : value),
});

/** Falls back to parsing when the field is not installed (tests). */
export function getRequests(state: EditorState): ParsedRequest[] {
  return state.field(requestsField, false) ?? parseRequests(state.doc.toString());
}
