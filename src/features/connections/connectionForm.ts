import type { AuthType } from "@/platform/bindings/AuthType";
import type { EsResponse } from "@/platform/bindings/EsResponse";
import { BackendError } from "@/platform/backend";
import { stripTrailingSlashes } from "@/core/text";
import type { ClusterRootResponse, Connection, Environment } from "./types";

export interface Form {
  id: string;
  name: string;
  url: string;
  authType: AuthType;
  username: string;
  /** Only what was typed in this session; a stored password is never read back. */
  password: string;
  environment: Environment;
  isNew: boolean;
}

export function emptyForm(): Form {
  return {
    id: crypto.randomUUID(),
    name: "",
    url: "http://localhost:9200",
    authType: "none",
    username: "",
    password: "",
    environment: "local",
    isNew: true,
  };
}

export function toForm(c: Connection): Form {
  return {
    id: c.id,
    name: c.name,
    url: c.url,
    authType: c.authType,
    username: c.username ?? "",
    password: "",
    environment: c.environment ?? "local",
    isNew: false,
  };
}

export function duplicateForm(c: Connection): Form {
  return { ...toForm(c), id: crypto.randomUUID(), name: `${c.name} copy`, isNew: true };
}

export function initialForm(connections: Connection[], activeId: string | null): Form {
  const open = connections.find((c) => c.id === activeId) ?? connections[0];
  return open ? toForm(open) : emptyForm();
}

export function toConnection(f: Form): Connection {
  return {
    id: f.id,
    name: f.name.trim(),
    url: stripTrailingSlashes(f.url.trim()),
    authType: f.authType,
    username: f.authType === "basic" ? f.username : undefined,
    environment: f.environment,
  };
}

const savesTheSame = (a: Connection, b: Connection) =>
  a.name === b.name &&
  a.url === b.url &&
  a.authType === b.authType &&
  a.username === b.username &&
  a.environment === b.environment;

/** Whether saving the form would store something other than what is saved (or, for a new one, than an empty form). */
export function isChanged(f: Form, saved: Connection | undefined): boolean {
  const untouched = saved ? toForm(saved) : emptyForm();
  return f.password !== "" || !savesTheSame(toConnection(f), toConnection(untouched));
}

export type FieldErrors = { name?: string; url?: string };

export function validate(f: Form): FieldErrors {
  const errors: FieldErrors = {};
  if (f.name.trim() === "") errors.name = "Enter a name.";
  // Checked as it would be saved: slashes alone are no address.
  if (!/^https?:\/\/\S+$/.test(toConnection(f).url)) errors.url = "Enter a URL that starts with http:// or https://.";
  return errors;
}

/** Names of this computer: what is sent to them never reaches a network. */
const THIS_COMPUTER = /^(localhost|.+\.localhost|127(\.\d{1,3}){3}|\[::1\])$/;

/** Whether the password would cross a network unencrypted: plain http to another machine. */
export function sendsPasswordInClear(f: Form): boolean {
  if (f.authType !== "basic") return false;
  let url: URL;
  try {
    url = new URL(f.url);
  } catch {
    return false;
  }
  return url.protocol === "http:" && !THIS_COMPUTER.test(url.hostname);
}

export type TestOutcome =
  | { kind: "connected"; cluster: string; version: string; ms: number }
  | { kind: "unrecognized"; status: string }
  | { kind: "http"; status: string; hint?: string; body: string }
  | { kind: "failed"; message: string };

const LOGIN_HINTS: Partial<Record<number, string>> = {
  401: "Check the username and password.",
  403: "This user may not read the cluster's root endpoint.",
};

const MAX_BODY_CHARS = 400;

/** The root endpoint's answer, or null when the body is something else (a web page, a proxy's own JSON). */
function clusterRoot(body: string): ClusterRootResponse | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== "object" || parsed === null) return null;
    const root = parsed as ClusterRootResponse;
    return typeof root.cluster_name === "string" || typeof root.version?.number === "string" ? root : null;
  } catch {
    return null;
  }
}

export function readTestResponse(res: EsResponse): TestOutcome {
  const status = `HTTP ${res.status} ${res.statusText}`.trim();
  if (res.status < 200 || res.status >= 300) {
    return { kind: "http", status, hint: LOGIN_HINTS[res.status], body: res.body.slice(0, MAX_BODY_CHARS) };
  }
  const root = clusterRoot(res.body);
  if (!root) return { kind: "unrecognized", status };
  const number = root.version?.number ?? "—";
  const distribution = root.version?.distribution;
  return {
    kind: "connected",
    cluster: root.cluster_name ?? "—",
    version: distribution ? `${distribution} ${number}` : number,
    ms: res.durationMs,
  };
}

// The backend opens its transport errors with the words the result already shows as its title.
const FAILED_TITLE_PREFIX = /^Could not connect:\s*/;

// The backend's own words for this send the user to Connections, which is where the result shows.
const NO_PASSWORD = "No password is saved for this connection. Enter it in the Password field.";

export function testFailure(e: unknown): TestOutcome {
  if (e instanceof BackendError && e.kind === "noPassword") return { kind: "failed", message: NO_PASSWORD };
  const message = e instanceof Error ? e.message : String(e);
  return { kind: "failed", message: message.replace(FAILED_TITLE_PREFIX, "") };
}
