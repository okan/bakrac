/** A tab with only whitespace is empty, so closing it needs no warning. */
export function tabHasContent(content: string): boolean {
  return content.trim() !== "";
}
