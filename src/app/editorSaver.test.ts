// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { hydrateTabs, useTabsStore } from "@/features/tabs";
import { flushEditorTabs, saveActiveTabContent } from "./editorSaver";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("editorSaver", () => {
  it("does not write the initial state or unchanged stored tabs", async () => {
    const tab = { id: "a", title: "A", titleLocked: true, content: "GET /a" };
    localStorage.setItem("bakrac:editorTabs", JSON.stringify([tab]));
    localStorage.setItem("bakrac:activeTabId", '"a"');
    const write = vi.spyOn(Storage.prototype, "setItem");
    await flushEditorTabs();
    await hydrateTabs();
    await flushEditorTabs();
    expect(write).not.toHaveBeenCalled();
  });

  it("flushes the latest edits and active tab once before the debounce expires", async () => {
    await hydrateTabs();
    const write = vi.spyOn(Storage.prototype, "setItem");
    const id = useTabsStore.getState().addTab();
    saveActiveTabContent("GET /old");
    saveActiveTabContent("GET /latest");
    expect(write).not.toHaveBeenCalled();
    await flushEditorTabs();
    await flushEditorTabs();
    expect(write).toHaveBeenCalledTimes(2);
    expect(JSON.parse(localStorage.getItem("bakrac:editorTabs")!)[1]).toMatchObject({ id, content: "GET /latest" });
    expect(localStorage.getItem("bakrac:activeTabId")).toBe(JSON.stringify(id));
  });

  it("waits for a write already started by the timer without repeating it", async () => {
    await hydrateTabs();
    const write = vi.spyOn(Storage.prototype, "setItem");
    vi.useFakeTimers();
    try {
      saveActiveTabContent("GET /in-flight");
      vi.advanceTimersByTime(100);
      await flushEditorTabs();
      expect(localStorage.getItem("bakrac:editorTabs")).toContain("GET /in-flight");
      expect(write).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps legacy editor text on disk as the first tab even without edits", async () => {
    localStorage.setItem("bakrac:editorContent", '"GET /legacy"');
    await hydrateTabs();
    await flushEditorTabs();
    expect(JSON.parse(localStorage.getItem("bakrac:editorTabs")!)).toMatchObject([{ content: "GET /legacy" }]);
  });
});
