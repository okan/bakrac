import { describe, expect, it } from "vitest";
import type { EsResponse } from "@/platform/bindings/EsResponse";
import { BackendError } from "@/platform/backend";
import type { Connection } from "./types";
import * as m from "./connectionForm";

const prod: Connection = {
  id: "b",
  name: "Prod EU",
  url: "https://prod:9200",
  authType: "basic",
  username: "elastic",
  environment: "production",
};
const legacy: Connection = { id: "a", name: "A", url: "http://a:9200", authType: "none" };
const res = (status: number, statusText: string, body: string): EsResponse => ({
  status,
  statusText,
  body,
  contentType: "application/json",
  durationMs: 12,
  sizeBytes: body.length,
});

describe("form model", () => {
  it("round-trips a saved connection unchanged", () => {
    expect(m.toConnection(m.toForm(prod))).toEqual(prod);
    expect(m.isChanged(m.toForm(prod), prod)).toBe(false);
    expect(m.isChanged(m.toForm(legacy), legacy)).toBe(false);
  });
  it("normalises what it saves", () => {
    const f = { ...m.emptyForm(), id: "x", name: "  Staging ", url: "  http://staging:9200//  ", username: "u" };
    expect(m.toConnection(f)).toEqual({
      id: "x",
      name: "Staging",
      url: "http://staging:9200",
      authType: "none",
      username: undefined,
      environment: "local",
    });
  });
  it("counts edits and a typed password as changes, but not padding", () => {
    const f = m.toForm(prod);
    expect(m.isChanged({ ...f, name: " Prod EU " }, prod)).toBe(false);
    expect(m.isChanged({ ...f, name: "Prod" }, prod)).toBe(true);
    expect(m.isChanged({ ...f, environment: "test" }, prod)).toBe(true);
    expect(m.isChanged({ ...f, authType: "none" }, prod)).toBe(true);
    expect(m.isChanged({ ...f, password: "s" }, prod)).toBe(true);
  });
  it("treats an untouched new form as unchanged", () => {
    expect(m.isChanged(m.emptyForm(), undefined)).toBe(false);
    expect(m.isChanged({ ...m.emptyForm(), name: "x" }, undefined)).toBe(true);
  });
  it("duplicates under a new id and without a password", () => {
    const d = m.duplicateForm(prod);
    expect(d).toMatchObject({ ...m.toForm(prod), id: d.id, name: "Prod EU copy", password: "", isNew: true });
    expect(d.id).not.toBe("b");
    expect(m.isChanged(d, undefined)).toBe(true);
  });
  it("opens the connection in use, else the first, else an empty form", () => {
    expect(m.initialForm([legacy, prod], "b").id).toBe("b");
    expect(m.initialForm([legacy, prod], null).id).toBe("a");
    expect(m.initialForm([], null)).toMatchObject({ isNew: true, name: "" });
  });
  it("validates the name and the URL", () => {
    const ok = { ...m.emptyForm(), name: "Local", url: " https://es.example:9243 " };
    expect(m.validate(ok)).toEqual({});
    expect(m.validate({ ...ok, name: "   " })).toEqual({ name: "Enter a name." });
    for (const url of ["", "localhost:9200", "ftp://x", "http://", "http://local host:9200"])
      expect(m.validate({ ...ok, url })).toEqual({ url: "Enter a URL that starts with http:// or https://." });
  });
  it("validates the URL as it would be saved", () => {
    const ok = { ...m.emptyForm(), name: "Local" };
    for (const url of ["http:///", "https:////"])
      expect(m.validate({ ...ok, url })).toEqual({ url: "Enter a URL that starts with http:// or https://." });
    expect(m.validate({ ...ok, url: "http://localhost:9200//" })).toEqual({});
  });
});

describe("a password over plain http", () => {
  const withPassword = (url: string): m.Form => ({ ...m.emptyForm(), url, authType: "basic", username: "elastic" });

  it.each([
    "http://es.example.com:9200",
    "http://10.0.0.5:9200",
    "  http://es.example.com:9200/  ",
    "http://localhost.example.com:9200",
    "http://127.example.com:9200",
  ])("is sent in the clear to %s", (url) => {
    expect(m.sendsPasswordInClear(withPassword(url))).toBe(true);
  });

  it.each([
    "https://es.example.com:9200",
    "http://localhost:9200",
    "http://dev.localhost:9200",
    "http://127.0.0.1:9200",
    "http://127.8.8.8:9200",
    "http://[::1]:9200",
    "es.example.com:9200",
    "",
  ])("is not sent in the clear to %s", (url) => {
    expect(m.sendsPasswordInClear(withPassword(url))).toBe(false);
  });

  it("is of no concern when no password is sent", () => {
    expect(m.sendsPasswordInClear({ ...withPassword("http://es.example.com:9200"), authType: "none" })).toBe(false);
  });
});

describe("reading a test answer", () => {
  const root = (extra: object = {}) =>
    JSON.stringify({ cluster_name: "orders-eu", version: { number: "9.1.0", ...extra } });
  it("reports cluster, version and time", () => {
    expect(m.readTestResponse(res(200, "OK", root()))).toEqual({
      kind: "connected",
      cluster: "orders-eu",
      version: "9.1.0",
      ms: 12,
    });
    expect(m.readTestResponse(res(200, "OK", root({ distribution: "opensearch" })))).toMatchObject({
      version: "opensearch 9.1.0",
    });
    expect(m.readTestResponse(res(200, "OK", '{"version":{"number":"9.1.0"}}'))).toMatchObject({ cluster: "—" });
  });
  it("does not call other 2xx answers a cluster", () => {
    for (const body of ["<html>", "{}", "[]", "null", ""])
      expect(m.readTestResponse(res(200, "OK", body))).toEqual({ kind: "unrecognized", status: "HTTP 200 OK" });
  });
  it("keeps the status, a hint for login errors and the start of the body", () => {
    expect(m.readTestResponse(res(401, "Unauthorized", "nope"))).toEqual({
      kind: "http",
      status: "HTTP 401 Unauthorized",
      hint: "Check the username and password.",
      body: "nope",
    });
    expect(m.readTestResponse(res(403, "Forbidden", ""))).toMatchObject({
      hint: "This user may not read the cluster's root endpoint.",
    });
    const long = m.readTestResponse(res(502, "", "x".repeat(900)));
    expect(long).toEqual({ kind: "http", status: "HTTP 502", hint: undefined, body: "x".repeat(400) });
  });
  it("turns a thrown error into its message", () => {
    expect(m.testFailure(new Error("connection refused"))).toEqual({ kind: "failed", message: "connection refused" });
    expect(m.testFailure("boom")).toEqual({ kind: "failed", message: "boom" });
  });
  it("does not repeat the result's own title in the message", () => {
    expect(m.testFailure(new Error("Could not connect: Connection refused (os error 61)"))).toEqual({
      kind: "failed",
      message: "Connection refused (os error 61)",
    });
    expect(m.testFailure(new Error("Request timed out after 5 s"))).toEqual({
      kind: "failed",
      message: "Request timed out after 5 s",
    });
  });
  it("says where to enter a missing password, in the window that shows the result", () => {
    const e = new BackendError(
      "noPassword",
      "No password is saved for this connection. Open Connections and enter it.",
    );
    expect(m.testFailure(e)).toEqual({
      kind: "failed",
      message: "No password is saved for this connection. Enter it in the Password field.",
    });
  });
});
