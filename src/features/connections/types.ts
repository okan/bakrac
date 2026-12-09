import type { AuthType } from "@/platform/bindings/AuthType";

/** Production connections require confirmation before write requests. */
export type Environment = "local" | "test" | "production";

export interface Connection {
  id: string;
  name: string;
  url: string;
  authType: AuthType;
  username?: string;
  /** Treated as "local" when absent. */
  environment?: Environment;
}

export interface ClusterInfo {
  name: string;
  version: string;
}

export interface ClusterRootResponse {
  cluster_name?: string;
  version?: { number?: string; distribution?: string };
}
