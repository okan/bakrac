// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HistoryPanel } from "./HistoryPanel";
import type { HistoryEntry } from "./types";

const entry = (id: string, path: string, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id,
  ts: Date.now() - 1000,
  connectionId: "c1",
  connectionName: "Local ES",
  method: "GET",
  path,
  body: "",
  status: 200,
  durationMs: 5,
  ...extra,
});
const history = [
  entry("1", "/orders/_search", { environment: "production" }),
  entry("2", "_cat/indices?v", { status: 404 }),
];

function setup() {
  const props = { onApply: vi.fn(), onDelete: vi.fn() };
  render(<HistoryPanel history={history} {...props} />);
  return { ...props, user: userEvent.setup() };
}

/** The list row for a path; the preview below the list shows the selected path too. */
const row = (path: string) =>
  within(document.querySelector<HTMLElement>(".history-list")!).getByText(path).closest("button")!;

describe("HistoryPanel", () => {
  it("focuses the search box and filters entries", async () => {
    const { user } = setup();
    const search = screen.getByRole("textbox", { name: "Search history" });
    expect(document.activeElement).toBe(search);
    await user.type(search, "_cat");
    const rows = screen
      .getAllByRole("button", { pressed: false })
      .concat(screen.queryAllByRole("button", { pressed: true }));
    expect(
      rows
        .filter((r) => r.className.includes("history-item"))
        .map((r) => within(r).getByText(/_cat|orders/).textContent),
    ).toEqual(["_cat/indices?v"]);
  });

  it("selects with Enter and adds to the editor with a second Enter", async () => {
    const { onApply, user } = setup();
    const second = row("_cat/indices?v");
    second.focus();
    await user.keyboard("{Enter}");
    expect(second.getAttribute("aria-pressed")).toBe("true");
    expect(onApply).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onApply).toHaveBeenCalledWith(history[1]);
  });

  it("adds to the editor on double click and marks production entries", async () => {
    const { onApply, user } = setup();
    const first = row("/orders/_search");
    expect(within(first).getByText("Production")).toBeTruthy();
    await user.dblClick(first);
    expect(onApply).toHaveBeenCalledWith(history[0]);
  });

  it("removes the selected entry", async () => {
    const { onDelete, user } = setup();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(onDelete).toHaveBeenCalledWith("1");
  });
});
