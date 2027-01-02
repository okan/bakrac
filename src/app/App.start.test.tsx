// @vitest-environment jsdom
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { EsResponse } from "@/platform/bindings/EsResponse";

const esRequest = vi.fn();
let beforeQuit: (() => Promise<void>) | null = null;
vi.mock("@/platform/backend", () => ({
  isTauri: false,
  esRequest: (...a: unknown[]) => esRequest(...a),
  onQuitRequested: (cb: () => Promise<void>) => {
    beforeQuit = cb;
    return Promise.resolve(() => {});
  },
  keychainSet: async () => {},
  keychainDelete: async () => {},
  saveResponse: async () => false,
}));

const ok = (body: unknown): EsResponse => ({
  status: 200,
  statusText: "OK",
  contentType: "application/json",
  body: JSON.stringify(body),
  durationMs: 1,
  sizeBytes: 1,
});

/** A fresh copy of the app and its stores: loading and connecting happen once per module instance. */
async function freshApp() {
  vi.resetModules();
  return (await import("./App")).default;
}

beforeEach(() => {
  beforeQuit = null;
  // jsdom has no layout; CodeMirror only needs these to exist.
  document.createRange = () => {
    const range = new Range();
    range.getBoundingClientRect = () => new DOMRect();
    range.getClientRects = () =>
      ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
    return range;
  };
  esRequest.mockImplementation((args: { path: string }) =>
    Promise.resolve(args.path === "/" ? ok({ cluster_name: "local-dev", version: { number: "8.17.0" } }) : ok([])),
  );
});

describe("App start", () => {
  it("answers an early quit without overwriting the stored tabs", async () => {
    const stored = JSON.stringify([
      { id: "orders", title: "Orders", titleLocked: true, content: "GET /orders" },
      { id: "draft", title: "Draft", titleLocked: true, content: "GET /products" },
    ]);
    localStorage.setItem("bakrac:editorTabs", stored);
    localStorage.setItem("bakrac:activeTabId", '"draft"');
    const App = await freshApp();
    render(<App />);
    // Nothing is shown until loading resolves, and loading has not resolved yet.
    expect(document.querySelector(".app")).toBeNull();
    expect(beforeQuit).not.toBeNull();
    await expect(beforeQuit!()).resolves.toBeUndefined();
    expect(localStorage.getItem("bakrac:editorTabs")).toBe(stored);
    expect(localStorage.getItem("bakrac:activeTabId")).toBe('"draft"');
  });

  it("loads and connects once when StrictMode mounts the app twice", async () => {
    localStorage.setItem(
      "bakrac:connections",
      JSON.stringify([{ id: "c1", name: "Local", url: "http://es:9200", authType: "none" }]),
    );
    localStorage.setItem("bakrac:activeConnectionId", JSON.stringify("c1"));
    const App = await freshApp();
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    await screen.findByText(/local-dev/);
    await new Promise((r) => setTimeout(r, 10));
    expect(esRequest.mock.calls.filter(([r]) => (r as { path: string }).path === "/")).toHaveLength(1);
  });
});
