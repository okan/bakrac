// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SavedPanel } from "./SavedPanel";
import type { SavedQuery } from "./types";

const query = (id: string, name: string, text: string): SavedQuery => ({ id, name, text, createdAt: 1, updatedAt: 1 });
const saved = [
  query("1", "Cluster health", "GET _cluster/health"),
  query("2", "Seed logs", "PUT /logs\n\nPOST /logs/_doc\n{}"),
];

function setup(list = saved) {
  const props = { onApply: vi.fn(), onRename: vi.fn(), onDelete: vi.fn() };
  render(<SavedPanel saved={list} {...props} />);
  return { ...props, user: userEvent.setup() };
}

const row = (name: string) => screen.getByText(name).closest("button")!;

describe("SavedPanel", () => {
  it("explains how to save when empty", () => {
    setup([]);
    expect(screen.getByText(/No saved requests yet/)).toBeTruthy();
  });

  it("searches names and request text", async () => {
    const { user } = setup();
    const search = screen.getByRole("textbox", { name: "Search saved requests" });
    expect(document.activeElement).toBe(search);
    await user.type(search, "_doc");
    expect(screen.queryByText("Cluster health")).toBeNull();
    expect(row("Seed logs").textContent).toContain("+1");
    await user.clear(search);
    await user.type(search, "nothing");
    expect(screen.getByText("No matches.")).toBeTruthy();
  });

  it("selects with Enter and adds to the editor with a second Enter or a double click", async () => {
    const { onApply, user } = setup();
    row("Seed logs").focus();
    await user.keyboard("{Enter}");
    expect(onApply).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onApply).toHaveBeenCalledWith(saved[1]);
    await user.dblClick(row("Cluster health"));
    expect(onApply).toHaveBeenLastCalledWith(saved[0]);
  });

  it("renames, refusing empty and duplicate names", async () => {
    const { onRename, user } = setup();
    await user.click(screen.getByRole("button", { name: "Rename" }));
    const input = screen.getByRole("textbox", { name: "New name" });
    expect(document.activeElement).toBe(input);
    await user.clear(input);
    expect(screen.getByText("Enter a name")).toBeTruthy();
    await user.type(input, "seed LOGS");
    expect(screen.getByText("Another saved request has this name")).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(onRename).not.toHaveBeenCalled();
    await user.clear(input);
    await user.type(input, "Health{Enter}");
    expect(onRename).toHaveBeenCalledWith("1", "Health");
  });

  it("cancels a rename with Escape without letting it reach the drawer", async () => {
    const { user } = setup();
    const onWindowEscape = vi.fn();
    window.addEventListener("keydown", onWindowEscape);
    await user.click(screen.getByRole("button", { name: "Rename" }));
    await user.keyboard("{Escape}");
    window.removeEventListener("keydown", onWindowEscape);
    expect(screen.queryByRole("textbox", { name: "New name" })).toBeNull();
    expect(onWindowEscape).not.toHaveBeenCalled();
  });

  it("deletes only after a second click", async () => {
    const { onDelete, user } = setup();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Click again to delete" }));
    expect(onDelete).toHaveBeenCalledWith("1");
  });
});
