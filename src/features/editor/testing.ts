import { EditorState } from "@codemirror/state";
import { CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { createConsoleCompletion } from "./autocomplete";
import type { FieldInfo } from "@/features/connections";

/** Runs the completion source on `doc` with the cursor at the `|` marker. */
export function complete(
  docWithCursor: string,
  indices: string[] = [],
  explicit = false,
  fields?: FieldInfo[],
  variables?: Map<string, string>,
): Promise<CompletionResult | null> {
  const pos = docWithCursor.indexOf("|");
  if (pos === -1) throw new Error("missing | cursor marker");
  const doc = docWithCursor.slice(0, pos) + docWithCursor.slice(pos + 1);
  const state = EditorState.create({ doc });
  const source = createConsoleCompletion({
    getIndices: () => indices,
    getFields: fields ? () => Promise.resolve(fields) : undefined,
    getVariables: variables ? () => variables : undefined,
  });
  return source(new CompletionContext(state, pos, explicit));
}

export function labels(res: CompletionResult | null) {
  return res ? res.options.map((o) => o.label) : [];
}
