// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { HistoryEntry } from "./types";
import { hydrateHistory, MAX_HISTORY, useHistoryStore } from "./store";

const entry = (id: string): HistoryEntry => ({
  id,
  ts: 1,
  connectionId: "c",
  connectionName: "Local",
  method: "GET",
  path: "/",
  body: "",
});

describe("history store", () => {
  it("puts new entries first and keeps 500", () => {
    useHistoryStore.setState({ history: Array.from({ length: 500 }, (_, i) => entry(`old-${i}`)) });
    useHistoryStore.getState().push([entry("new")]);
    const { history } = useHistoryStore.getState();
    expect(MAX_HISTORY).toBe(500);
    expect(history).toHaveLength(500);
    expect(history[0].id).toBe("new");
    expect(history[history.length - 1].id).toBe("old-498");
  });

  it("removes one entry and clears all", () => {
    useHistoryStore.setState({ history: [entry("a"), entry("b")] });
    useHistoryStore.getState().remove("a");
    expect(useHistoryStore.getState().history.map((h) => h.id)).toEqual(["b"]);
    useHistoryStore.getState().clear();
    expect(useHistoryStore.getState().history).toEqual([]);
  });

  it("loads stored history and writes changes under its key", async () => {
    localStorage.setItem("bakrac:history", JSON.stringify([entry("stored")]));
    await hydrateHistory();
    expect(useHistoryStore.getState().history.map((h) => h.id)).toEqual(["stored"]);
    useHistoryStore.getState().push([entry("fresh")]);
    await vi.waitFor(() =>
      expect(JSON.parse(localStorage.getItem("bakrac:history")!).map((h: HistoryEntry) => h.id)).toEqual([
        "fresh",
        "stored",
      ]),
    );
  });
});
