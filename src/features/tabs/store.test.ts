// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { hydrateTabs, persistTabs, useTabsStore } from "./store";

const tabs = () => useTabsStore.getState();

beforeEach(() => {
  localStorage.clear();
});

describe("tabs store", () => {
  it("ignores unchanged content and late updates to a closed tab", () => {
    const closed = tabs().addTab();
    tabs().closeTab(closed);
    const before = tabs();
    tabs().setContent(before.activeTabId, before.editorTabs[0].content);
    tabs().setContent(closed, "GET /old");
    tabs().setResults(closed, [{ method: "GET", path: "/old", error: "Stopped." }]);
    expect(tabs().resultsByTab[closed]).toBeUndefined();
    expect(tabs()).toBe(before);
  });

  it("adds, selects, renames and closes tabs", () => {
    const first = tabs().activeTabId;
    const second = tabs().addTab();
    expect(tabs().editorTabs).toHaveLength(2);
    expect(tabs().activeTabId).toBe(second);

    tabs().setContent(second, "GET /orders/_search");
    expect(tabs().editorTabs[1]).toMatchObject({ content: "GET /orders/_search", titleLocked: false });

    tabs().renameTab(second, "Orders");
    tabs().setContent(second, "GET /products/_search");
    expect(tabs().editorTabs[1]).toMatchObject({ title: "Orders", titleLocked: true });

    tabs().setActive(first);
    expect(tabs().activeTabId).toBe(first);
    expect(tabs().closeTab(first)).toBe(second);
    expect(tabs().editorTabs.map((t) => t.id)).toEqual([second]);
    expect(tabs().closeTab(second)).toBeNull();
  });

  it("closes an empty tab at once and asks before closing a tab with content", () => {
    const first = tabs().activeTabId;
    const second = tabs().addTab();
    tabs().requestClose(second);
    expect(tabs().editorTabs.map((t) => t.id)).toEqual([first]);
    expect(tabs().pendingCloseId).toBeNull();

    tabs().addTab();
    tabs().setContent(first, "GET /orders/_search");
    tabs().requestClose(first);
    expect(tabs().pendingCloseId).toBe(first);
    expect(tabs().editorTabs).toHaveLength(2);

    tabs().cancelClose();
    expect(tabs().pendingCloseId).toBeNull();
    expect(tabs().editorTabs).toHaveLength(2);

    tabs().requestClose(first);
    tabs().confirmClose();
    expect(tabs().pendingCloseId).toBeNull();
    expect(tabs().editorTabs.map((t) => t.id)).not.toContain(first);
  });

  it("migrates the old editor text into a single tab", async () => {
    localStorage.setItem("bakrac:editorContent", JSON.stringify("GET /legacy"));
    await hydrateTabs();
    expect(tabs().editorTabs).toHaveLength(1);
    expect(tabs().editorTabs[0].content).toBe("GET /legacy");
    expect(tabs().editorTabs[0].titleLocked).toBe(false);
  });

  it("loads stored tabs and writes them back", async () => {
    localStorage.setItem(
      "bakrac:editorTabs",
      JSON.stringify([
        { id: "a", title: "A", titleLocked: true, content: "GET /a" },
        { id: "b", title: "B", titleLocked: false, content: "GET /b" },
      ]),
    );
    localStorage.setItem("bakrac:activeTabId", JSON.stringify("b"));
    await hydrateTabs();
    expect(tabs().activeTabId).toBe("b");
    tabs().setContent("b", "GET /b2");
    await persistTabs();
    expect(JSON.parse(localStorage.getItem("bakrac:editorTabs")!)).toMatchObject([
      { id: "a", content: "GET /a" },
      { id: "b", content: "GET /b2" },
    ]);
    expect(JSON.parse(localStorage.getItem("bakrac:activeTabId")!)).toBe("b");
  });
});
