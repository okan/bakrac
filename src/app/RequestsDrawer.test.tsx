// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RequestsDrawer } from "./RequestsDrawer";
import { useOverlayStore, type DrawerTab } from "./overlays";
import { useHistoryStore } from "@/features/history";
import { useSavedStore } from "@/features/saved";
import { renderWithEditor } from "@/test/withEditor";

function setup(tab: DrawerTab) {
  const onClose = vi.fn();
  useOverlayStore.setState({ drawer: true, drawerTab: tab });
  useHistoryStore.setState({
    history: [
      { id: "h1", ts: Date.now(), connectionId: "c1", connectionName: "Local", method: "GET", path: "/", body: "" },
    ],
  });
  useSavedStore.setState({
    savedQueries: [{ id: "s1", name: "Health", text: "GET _cluster/health", createdAt: 1, updatedAt: 1 }],
  });
  const editor = renderWithEditor(<RequestsDrawer onClose={onClose} />);
  return { editor, onClose, user: userEvent.setup() };
}

const drawerTab = () => useOverlayStore.getState().drawerTab;

describe("RequestsDrawer", () => {
  it("shows the history tab with its Clear action", async () => {
    const { user } = setup("history");
    expect(screen.getByRole("tab", { name: /History/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("textbox", { name: "Search history" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(useHistoryStore.getState().history).toEqual([]);
    await user.click(screen.getByRole("tab", { name: /Saved/ }));
    expect(drawerTab()).toBe("saved");
  });

  it("shows saved requests without the history actions", () => {
    setup("saved");
    expect(screen.getByRole("tab", { name: "Saved 1" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Health")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  it("moves between tabs with the arrow keys and keeps focus on the tabs", async () => {
    const { user } = setup("history");
    const history = screen.getByRole("tab", { name: /History/ });
    expect(history.tabIndex).toBe(0);
    expect(screen.getByRole("tab", { name: /Saved/ }).tabIndex).toBe(-1);
    history.focus();
    await user.keyboard("{ArrowRight}");
    expect(drawerTab()).toBe("saved");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /Saved/ }));
    await user.keyboard("{ArrowRight}");
    expect(drawerTab()).toBe("history");
    const changes = vi.fn();
    const unsubscribe = useOverlayStore.subscribe(changes);
    await user.click(screen.getByRole("tab", { name: /History/ }));
    unsubscribe();
    expect(changes).not.toHaveBeenCalled();
  });

  it("closes with Escape and the Close button", async () => {
    const { onClose, user } = setup("saved");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("inserts a history entry into the editor and closes", async () => {
    const { editor, onClose, user } = setup("history");
    await user.dblClick(screen.getByRole("button", { name: /^GET/ }));
    expect(editor.insertRequest).toHaveBeenCalledWith("GET /");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("inserts a saved request with its name as a comment and closes", async () => {
    const { editor, onClose, user } = setup("saved");
    await user.dblClick(screen.getByText("Health"));
    expect(editor.insertRequest).toHaveBeenCalledWith("# Health\nGET _cluster/health");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("is modal and keeps Tab inside", async () => {
    const { user } = setup("history");
    expect(screen.getByRole("dialog", { name: "Requests" }).getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Search history" }));
    screen.getByRole("tab", { name: /History/ }).focus();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /History/ }));
  });
});
