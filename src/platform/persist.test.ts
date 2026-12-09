// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createStore } from "zustand";
import { persisted } from "./persist";
import { makeDebouncedSaver } from "./storage";

const make = () =>
  createStore<{ variables: string[]; requestTimeoutMs: number; transient: number }>(() => ({
    variables: [],
    requestTimeoutMs: 0,
    transient: 0,
  }));
const defaults = { variables: [] as string[], requestTimeoutMs: 120_000 };
const sanitize = { requestTimeoutMs: (v: unknown) => (typeof v === "number" ? v : undefined) };

describe("persisted", () => {
  it("loads defaults from empty storage and writes nothing", async () => {
    const store = make();
    await persisted(store, defaults, sanitize).hydrate();
    expect(store.getState()).toMatchObject({ variables: [], requestTimeoutMs: 120_000 });
    expect(localStorage.length).toBe(0);
  });

  it("loads stored values and falls back when one is damaged", async () => {
    localStorage.setItem("bakrac:variables", JSON.stringify(["a"]));
    localStorage.setItem("bakrac:requestTimeoutMs", JSON.stringify("soon"));
    const store = make();
    await persisted(store, defaults, sanitize).hydrate();
    expect(store.getState()).toMatchObject({ variables: ["a"], requestTimeoutMs: 120_000 });
  });

  it("writes a key when its value changes and leaves other fields alone", async () => {
    const store = make();
    await persisted(store, defaults, sanitize).hydrate();
    store.setState({ variables: ["x"], transient: 5 });
    await vi.waitFor(() => expect(localStorage.getItem("bakrac:variables")).toBe('["x"]'));
    expect(localStorage.getItem("bakrac:transient")).toBeNull();
    expect(localStorage.getItem("bakrac:requestTimeoutMs")).toBeNull();
  });

  it("writes nothing and keeps one listener when hydrated twice at once (StrictMode boot)", async () => {
    localStorage.setItem("bakrac:variables", JSON.stringify(["a"]));
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const store = make();
    const persistence = persisted(store, defaults, sanitize);
    await Promise.all([persistence.hydrate(), persistence.hydrate()]);
    await new Promise((r) => setTimeout(r));
    expect(setItem).not.toHaveBeenCalled();
    store.setState({ variables: ["x"] });
    await vi.waitFor(() => expect(localStorage.getItem("bakrac:variables")).toBe('["x"]'));
    await new Promise((r) => setTimeout(r));
    expect(setItem).toHaveBeenCalledTimes(1);
    setItem.mockRestore();
  });
});

describe("makeDebouncedSaver", () => {
  it("flushes a debounced value at once", async () => {
    const saver = makeDebouncedSaver<string>("editorContent", 10_000);
    saver.save("GET /");
    await saver.flush();
    expect(localStorage.getItem("bakrac:editorContent")).toBe('"GET /"');
  });
});
