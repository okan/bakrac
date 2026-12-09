import type { Plugin } from "vite";
import { DEV_PROXY_HEADER } from "../src/platform/devProxy.ts";
import type { EsRequest } from "../src/platform/bindings/EsRequest.ts";
import { describeDuration, stripTrailingSlashes } from "../src/core/text.ts";

/** Same default as the Rust backend when the app does not choose a timeout. */
const DEFAULT_TIMEOUT_MS = 120_000;

interface UpstreamResponse {
  status: number;
  statusText: string;
  contentType: string;
  text: string;
}

class ProxyError extends Error {
  constructor(
    readonly kind: "timeout" | "network",
    message: string,
    cause: unknown,
  ) {
    super(message, { cause });
  }
}

/** node:http(s) rather than fetch, which cannot send a body with GET. */
async function sendUpstream(
  url: URL,
  method: string,
  headers: Record<string, string>,
  payload: string | undefined,
  signal: AbortSignal,
): Promise<UpstreamResponse> {
  const mod = url.protocol === "https:" ? await import("node:https") : await import("node:http");
  return new Promise((resolve, reject) => {
    const r = mod.request(url, { method, headers, signal }, (resp) => {
      let text = "";
      resp.setEncoding("utf8");
      resp.on("data", (c: string) => (text += c));
      resp.on("end", () =>
        resolve({
          status: resp.statusCode ?? 0,
          statusText: resp.statusMessage ?? "",
          contentType: String(resp.headers["content-type"] ?? ""),
          text,
        }),
      );
    });
    r.on("error", reject);
    if (payload !== undefined) r.write(payload);
    r.end();
  });
}

async function forward(raw: string, clientGone: AbortSignal): Promise<string> {
  const {
    connection,
    method,
    path,
    body,
    ndjson,
    requestId,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = JSON.parse(raw) as EsRequest;
  const base = stripTrailingSlashes(String(connection.url));
  const p = String(path).trim();
  const url = new URL(p.startsWith("/") ? base + p : `${base}/${p}`);
  const headers: Record<string, string> = {};
  if (connection.authType === "basic") {
    const token = Buffer.from(`${connection.username ?? ""}:${connection.password ?? ""}`).toString("base64");
    headers.authorization = `Basic ${token}`;
  }
  let payload: string | undefined;
  if (body?.trim()) {
    headers["content-type"] = ndjson ? "application/x-ndjson" : "application/json";
    payload = ndjson && !body.endsWith("\n") ? body + "\n" : body;
    headers["content-length"] = String(Buffer.byteLength(payload));
  }
  // Lets the app find the request's tasks on the cluster when it is stopped.
  if (requestId) headers["x-opaque-id"] = requestId;
  const timeout = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : null;
  const signal = timeout ? AbortSignal.any([clientGone, timeout]) : clientGone;
  const started = Date.now();
  let result: UpstreamResponse;
  try {
    result = await sendUpstream(url, method, headers, payload, signal);
  } catch (e) {
    if (timeout?.aborted) throw new ProxyError("timeout", `Request timed out after ${describeDuration(timeoutMs)}`, e);
    throw e;
  }
  return JSON.stringify({
    status: result.status,
    statusText: result.statusText,
    contentType: result.contentType,
    body: result.text,
    durationMs: Date.now() - started,
    sizeBytes: Buffer.byteLength(result.text),
  });
}

/**
 * Dev-only proxy so the UI can talk to Elasticsearch when running in a plain
 * browser (`pnpm dev`). Inside Tauri the Rust backend handles requests instead.
 */
export function esDevProxy(): Plugin {
  return {
    name: "es-dev-proxy",
    configureServer(server) {
      server.middlewares.use("/__es", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end();
          return;
        }
        // Only the app itself may use this proxy. Browsers can send cross-site
        // "simple" POSTs without a preflight, so require JSON plus a custom
        // header (which forces a preflight this middleware never answers) and
        // reject any foreign Origin.
        const origin = req.headers.origin;
        const sameOrigin = !origin || origin === `http://${req.headers.host}`;
        const isJson = String(req.headers["content-type"] ?? "").startsWith("application/json");
        if (!sameOrigin || !isJson || req.headers[DEV_PROXY_HEADER] !== "1") {
          res.statusCode = 403;
          res.end();
          return;
        }
        // Stopping a request in the app closes this connection; stop the upstream request too.
        const clientGone = new AbortController();
        res.on("close", () => {
          if (!res.writableEnded) clientGone.abort();
        });
        let raw = "";
        req.on("data", (c: Buffer) => (raw += c.toString()));
        req.on("end", () => void handle());
        const handle = async () => {
          res.setHeader("content-type", "application/json");
          try {
            res.end(await forward(raw, clientGone.signal));
          } catch (e) {
            res.statusCode = 502;
            const err = e as Error & { cause?: Error; code?: string };
            // Connection failures can come with an empty message and the reason in `code` or `cause`.
            const msg = [err.code, err.message || err.cause?.message].filter(Boolean).join(" ") || String(e);
            const kind = e instanceof ProxyError ? e.kind : "network";
            res.end(JSON.stringify({ error: { kind, message: msg } }));
          }
        };
      });
    },
  };
}
