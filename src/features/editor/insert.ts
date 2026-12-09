import { parseRequests } from "@/core/parser";

/**
 * `before` is the character before the insertion point ("" at the start of the document) and
 * `after` the two characters after it. `cursor` skips leading comment lines such as a saved
 * request's name, so ⌘↩ runs the first inserted request.
 */
export function requestInsertion(text: string, before: string, after: string): { insert: string; cursor: number } {
  const trimmed = text.trim();
  const prefix = before === "" ? "" : before === "\n" ? "\n" : "\n\n";
  // Reuse line breaks that already follow: a blank line, or the document's final newline.
  const suffix = after === "\n" || after.startsWith("\n\n") ? "" : "\n";
  const first = parseRequests(trimmed)[0]?.from ?? 0;
  return { insert: prefix + trimmed + suffix, cursor: prefix.length + first };
}
