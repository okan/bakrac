import type { ErrorKind } from "@/platform/bindings/ErrorKind";
import type { ErrorPayload } from "@/platform/bindings/ErrorPayload";
import type { EsRequest } from "@/platform/bindings/EsRequest";
import type { EsResponse } from "@/platform/bindings/EsResponse";
import { isNdjsonPath } from "@/core/endpoints";
import { DEV_PROXY_HEADER } from "./devProxy";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const STOPPED_MESSAGE = "Request stopped";

/** Every failure that leaves this module: the backend's kind of error, with the text the user sees. */
export class BackendError extends Error {
  override readonly name = "BackendError";
  readonly kind: ErrorKind;
  constructor(kind: ErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.kind = kind;
  }
}

// A kind added in Rust fails the typecheck here until it is listed.
const KNOWN_KINDS: Record<ErrorKind, true> = {
  stopped: true,
  timeout: true,
  connect: true,
  noPassword: true,
  keychain: true,
  invalidRequest: true,
  network: true,
  save: true,
};
const ERROR_KINDS: readonly string[] = Object.keys(KNOWN_KINDS);

function backendShape(e: unknown): ErrorPayload | undefined {
  if (typeof e !== "object" || e === null) return undefined;
  const { kind, message } = e as { kind?: unknown; message?: unknown };
  if (typeof kind !== "string" || typeof message !== "string" || !ERROR_KINDS.includes(kind)) return undefined;
  return { kind: kind as ErrorKind, message };
}

export function toBackendError(e: unknown): BackendError {
  if (e instanceof BackendError) return e;
  const shape = backendShape(e);
  if (shape) return new BackendError(shape.kind, shape.message);
  if (e instanceof Error) return new BackendError("network", e.message, { cause: e });
  return new BackendError("network", String(e));
}

/** An `EsRequest` as callers write it: `ndjson` is derived from the path. */
type EsRequestArgs = Omit<EsRequest, "ndjson"> & {
  /** Aborting it stops the request, which then fails with STOPPED_MESSAGE. Needs `requestId` inside Tauri. */
  signal?: AbortSignal;
};

/**
 * Backend bridge. Inside Tauri the Rust side performs the HTTP call and reads
 * the password from the OS keychain. In a plain browser (vite dev) a small
 * dev-server proxy does the same so the UI can be exercised without Tauri.
 */
export async function esRequest(args: EsRequestArgs): Promise<EsResponse> {
  const { signal, ...request } = args;
  if (signal?.aborted) throw new BackendError("stopped", STOPPED_MESSAGE);
  const payload: EsRequest = { ...request, ndjson: isNdjsonPath(request.path) };
  if (isTauri) {
    const { invoke } = await import("@tauri-apps/api/core");
    const stop = () => {
      invoke("es_cancel", { requestId: request.requestId }).catch(() => undefined);
    };
    if (request.requestId) signal?.addEventListener("abort", stop, { once: true });
    try {
      return await invoke<EsResponse>("es_request", { request: payload });
    } catch (e) {
      throw toBackendError(e);
    } finally {
      signal?.removeEventListener("abort", stop);
    }
  }
  const connection = { ...request.connection };
  if (connection.authType === "basic" && connection.password === undefined) {
    connection.password = devSecrets.get(connection.id) ?? "";
  }
  try {
    const res = await fetch("/__es", {
      method: "POST",
      // The custom header forces a CORS preflight, which the dev proxy never
      // approves, so other sites cannot drive it (see scripts/es-dev-proxy.ts).
      headers: { "content-type": "application/json", [DEV_PROXY_HEADER]: "1" },
      body: JSON.stringify({ ...payload, connection }),
      signal,
    });
    const data = (await res.json()) as { error?: unknown };
    if (!res.ok) throw toBackendError(data.error ?? "Request failed");
    return data as EsResponse;
  } catch (e) {
    // Aborting the fetch closes the connection; the dev proxy then aborts its own request.
    if (signal?.aborted) throw new BackendError("stopped", STOPPED_MESSAGE, { cause: e });
    throw toBackendError(e);
  }
}

export async function onQuitRequested(beforeQuit: () => Promise<void>): Promise<() => void> {
  if (!isTauri) return () => {};
  const [{ listen }, { invoke }] = await Promise.all([import("@tauri-apps/api/event"), import("@tauri-apps/api/core")]);
  return listen("bakrac://quit-requested", () => {
    void (async () => {
      try {
        await beforeQuit();
      } finally {
        await invoke("quit_now");
      }
    })();
  });
}

/** Opens a save dialog and writes `body`. Resolves to false when the user cancels. */
export async function saveResponse(suggestedName: string, body: string): Promise<boolean> {
  if (!isTauri) return false;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<boolean>("save_response", { suggestedName, body }).catch((e: unknown) => {
    throw toBackendError(e);
  });
}

export async function keychainSet(id: string, password: string) {
  if (isTauri) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("keychain_set", { id, password }).catch((e: unknown) => {
      throw toBackendError(e);
    });
  } else {
    devSecrets.set(id, password);
  }
}

export async function keychainDelete(id: string) {
  if (isTauri) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("keychain_delete", { id }).catch((e: unknown) => {
      throw toBackendError(e);
    });
  } else {
    devSecrets.delete(id);
  }
}

/**
 * Browser-only fallback used during `vite` development, never inside Tauri.
 * Passwords live in memory only (never in localStorage), so after a page
 * reload they have to be entered again in the Connections dialog.
 */
const devSecretStore = new Map<string, string>();
const devSecrets = {
  get: (id: string) => devSecretStore.get(id) ?? null,
  set: (id: string, v: string) => {
    devSecretStore.set(id, v);
  },
  delete: (id: string) => {
    devSecretStore.delete(id);
  },
};
