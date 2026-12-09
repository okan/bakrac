/** Removes trailing "/" characters without a backtracking regex. */
export function stripTrailingSlashes(s: string): string {
  let end = s.length;
  while (end > 0 && s.codePointAt(end - 1) === 47 /* "/" */) end--;
  return s.slice(0, end);
}

/** "2 min", "30 s" or "200 ms"; the same wording as the backend's timeout errors. */
export function describeDuration(ms: number): string {
  const secs = Math.floor(ms / 1000);
  if (secs >= 60 && secs % 60 === 0) return `${secs / 60} min`;
  return secs > 0 ? `${secs} s` : `${ms} ms`;
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
