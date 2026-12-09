import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Connection } from "@/features/connections";
import type { PreparedRequest } from "./run";

const esRequest = vi.fn();
vi.mock("@/platform/backend", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/platform/backend")>()),
  esRequest: (...a: unknown[]) => esRequest(...a),
}));
const { sendPrepared } = await import("./execute");
const { BackendError } = await import("@/platform/backend");

const conn: Connection = { id: "c1", name: "Local", url: "http://localhost:9200", authType: "none" };
const prepared = (method: string, path: string): PreparedRequest => ({
  method,
  path,
  body: "",
  missing: [],
  original: { method, path, body: "", from: 0, to: 0, bodyFrom: 0, bodyTo: 0, line: 1, bodyHasComments: false },
});
const signal = () => new AbortController().signal;

describe("sendPrepared", () => {
  beforeEach(() => {
    esRequest.mockReset();
  });

  it("adds the cluster note to a timed-out write, not to a read", async () => {
    esRequest.mockRejectedValue(new BackendError("timeout", "Request timed out after 30 s"));
    expect((await sendPrepared(conn, prepared("POST", "/a/_update_by_query"), signal(), 30_000)).block.error).toBe(
      "Request timed out after 30 s. The cluster may still be running it.",
    );
    expect((await sendPrepared(conn, prepared("GET", "/a/_search"), signal(), 30_000)).block.error).toBe(
      "Request timed out after 30 s",
    );
  });

  it("reports a rejection without an error object like any other unknown failure", async () => {
    esRequest.mockRejectedValue("socket closed");
    expect((await sendPrepared(conn, prepared("POST", "/a/_doc"), signal(), 30_000)).block.error).toBe("socket closed");
    esRequest.mockRejectedValue(null);
    expect((await sendPrepared(conn, prepared("POST", "/a/_doc"), signal(), 30_000)).block.error).toBe("null");
  });
});
