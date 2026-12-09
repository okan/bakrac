import type { EsResponse } from "@/platform/bindings/EsResponse";

export interface OutputBlock {
  method: string;
  path: string;
  response?: EsResponse;
  error?: string;
  /** Stopped by the user, or not sent because an earlier request was; `error` says which. */
  stopped?: boolean;
}
