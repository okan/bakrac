/** Shared by all connections. */
export interface SavedQuery {
  id: string;
  name: string;
  /** Request text as written in the editor, starting at the first method line. */
  text: string;
  createdAt: number;
  updatedAt: number;
}
