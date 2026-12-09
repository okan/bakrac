import type { Environment } from "@/features/connections";
import type { ParsedRequest } from "@/core/parser";
import { substituteBody, substitutePath, type VariableValues } from "@/core/placeholders";
import { irreversibleReason, isWriteRequest } from "@/core/endpoints";

export interface PreparedRequest {
  method: string;
  path: string;
  body: string;
  /** The request as written in the editor; history keeps this form. */
  original: ParsedRequest;
  /** Undefined variable names; such a request is never sent. */
  missing: string[];
}

export function prepareRequests(reqs: ParsedRequest[], values: VariableValues): PreparedRequest[] {
  return reqs.map((r) => {
    const path = substitutePath(r.path, values);
    const body = substituteBody(r.body, values);
    return {
      method: r.method,
      path: path.result,
      body: body.result,
      original: r,
      missing: [...new Set([...path.missing, ...body.missing])],
    };
  });
}

export interface ConfirmItem {
  method: string;
  /** Resolved path, exactly what will be sent. */
  path: string;
  irreversible: boolean;
  reason?: string;
}

/**
 * The write requests that need confirmation before running, or null when the
 * batch can run directly. Only production connections ask; requests with
 * undefined variables are excluded because they will not be sent.
 */
export function productionConfirmation(
  prepared: PreparedRequest[],
  environment: Environment | undefined,
): ConfirmItem[] | null {
  if (environment !== "production") return null;
  const items = prepared
    .filter((p) => p.missing.length === 0 && isWriteRequest(p.method, p.path))
    .map((p) => {
      const reason = irreversibleReason(p.method, p.path, p.body);
      return { method: p.method, path: p.path, irreversible: reason !== null, ...(reason ? { reason } : {}) };
    });
  return items.length ? items : null;
}

/**
 * Text the user must type before an irreversible batch runs: the cluster
 * name when known, else the connection name. Null when no typing is needed.
 */
export function confirmationPhrase(
  items: ConfirmItem[],
  clusterName: string | undefined,
  connectionName: string,
): string | null {
  return items.some((i) => i.irreversible) ? (clusterName ?? connectionName) : null;
}
