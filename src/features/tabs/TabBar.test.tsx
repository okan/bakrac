// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfirmCloseDialog } from "./ConfirmCloseDialog";
import { TabBar } from "./TabBar";
import { useTabsStore } from "./store";

describe("TabBar", () => {
  it("creates a tab, switches to it and closes it", async () => {
    const user = userEvent.setup();
    render(<TabBar />);
    expect(screen.getByRole("tab", { selected: true })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "New tab" }));
    expect(useTabsStore.getState().editorTabs).toHaveLength(2);
    expect(screen.getByRole("tab", { name: "Untitled 1" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Untitled 2" })).toBeTruthy();

    await user.click(screen.getAllByRole("tab")[0]);
    expect(useTabsStore.getState().activeTabId).toBe(useTabsStore.getState().editorTabs[0].id);

    await user.click(screen.getAllByRole("button", { name: /Close/ })[1]);
    expect(useTabsStore.getState().editorTabs).toHaveLength(1);
  });

  it("renames a tab on double click", async () => {
    const user = userEvent.setup();
    render(<TabBar />);
    await user.dblClick(screen.getByRole("tab"));
    const input = screen.getByRole("textbox", { name: "Tab name" });
    await user.clear(input);
    await user.type(input, "Scratch{Enter}");
    expect(useTabsStore.getState().editorTabs[0]).toMatchObject({ title: "Scratch", titleLocked: true });
  });

  it("renames the focused tab with F2", async () => {
    const user = userEvent.setup();
    render(<TabBar />);
    screen.getByRole("tab").focus();
    await user.keyboard("{F2}");
    const input = screen.getByRole("textbox", { name: "Tab name" });
    await user.clear(input);
    await user.type(input, "Orders{Enter}");
    expect(useTabsStore.getState().editorTabs[0]).toMatchObject({ title: "Orders", titleLocked: true });
  });

  it("asks before closing a tab that has content", async () => {
    const user = userEvent.setup();
    useTabsStore.getState().addTab();
    render(
      <>
        <TabBar />
        <ConfirmCloseDialog />
      </>,
    );

    await user.click(screen.getByRole("button", { name: "Close Untitled 1" }));
    expect(screen.getByRole("dialog", { name: "Close Untitled 1?" })).toBeTruthy();
    expect(useTabsStore.getState().editorTabs).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useTabsStore.getState().editorTabs).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Close Untitled 1" }));
    await user.click(screen.getByRole("button", { name: /^Close$/ }));
    expect(useTabsStore.getState().editorTabs).toHaveLength(1);
    expect(screen.getByRole("tab", { name: "Untitled 1" })).toBeTruthy();
  });

  it("keeps Untitled numbers after the tab content changes", () => {
    useTabsStore.getState().setContent(useTabsStore.getState().activeTabId, "GET /orders/_search");
    render(<TabBar />);
    expect(screen.getByRole("tab", { name: "Untitled 1" })).toBeTruthy();
  });

  it("scrolls the active tab into view", async () => {
    const user = userEvent.setup();
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    render(<TabBar />);
    await user.click(screen.getByRole("button", { name: "New tab" }));
    expect(scroll).toHaveBeenCalled();
    expect(screen.getByRole("tab", { name: "Untitled 2", selected: true })).toBeTruthy();
  });

  it("focuses the surviving tab after closing another tab", async () => {
    const user = userEvent.setup();
    useTabsStore.getState().addTab();
    render(
      <>
        <TabBar />
        <ConfirmCloseDialog />
      </>,
    );

    await user.click(screen.getByRole("tab", { name: "Untitled 1" }));
    await user.click(screen.getByRole("button", { name: "Close Untitled 2" }));
    expect(useTabsStore.getState().editorTabs).toHaveLength(1);
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Untitled 1" }));

    await user.click(screen.getByRole("button", { name: "New tab" }));
    useTabsStore.getState().setContent(useTabsStore.getState().activeTabId, "GET /orders");
    await user.click(screen.getByRole("button", { name: "Close Untitled 2" }));
    await user.click(screen.getByRole("button", { name: /^Close$/ }));
    expect(useTabsStore.getState().editorTabs).toHaveLength(1);
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Untitled 1" }));
  });
});
