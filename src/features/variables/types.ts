export interface Variable {
  id: string;
  name: string;
  value: string;
  /** Per-connection values keyed by connection id. */
  overrides?: Record<string, string>;
}
