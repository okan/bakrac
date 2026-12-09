import type { Environment } from "@/features/connections";

export interface HistoryEntry {
  id: string;
  ts: number;
  connectionId: string;
  connectionName: string;
  method: string;
  path: string;
  body: string;
  status?: number;
  durationMs?: number;
  environment?: Environment;
}
