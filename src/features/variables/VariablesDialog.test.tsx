// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { VariablesDialog } from "./VariablesDialog";
import { useConnectionsStore, type Connection } from "@/features/connections";
import { useVariablesStore } from "./store";
import { useNoticeStore } from "@/shared/notices";
import type { Variable } from "./types";

const active: Connection = {
  id: "local",
  name: "Local ES",
  url: "http://localhost:9200",
  authType: "none",
  environment: "local",
};
const vars: Variable[] = [
  { id: "1", name: "index", value: "products", overrides: { local: "orders", prod: "orders-v2" } },
  { id: "2", name: "size", value: "3" },
];

function setup(variables = vars) {
  useConnectionsStore.setState({ connections: [active], activeConnectionId: "local" });
  useVariablesStore.setState({ variables });
  const onClose = vi.fn();
  render(<VariablesDialog onClose={onClose} />);
  return {
    onClose,
    user: userEvent.setup(),
    inputs: () => Array.from(document.querySelectorAll<HTMLInputElement>(".vars-grid input")),
  };
}

describe("VariablesDialog", () => {
  it("moves through fields with Enter and adds a row after the last one", async () => {
    const { user, inputs } = setup();
    inputs()[0].focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toBe(inputs()[1]);
    inputs()[inputs().length - 1].focus();
    await user.keyboard("{Enter}");
    expect(inputs()).toHaveLength(9);
    expect(document.activeElement).toBe(inputs()[6]);
  });

  it("saves with Cmd+Enter, keeping other connections' overrides", async () => {
    const { onClose, user, inputs } = setup();
    const override = inputs()[5];
    await user.type(override, "50");
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    expect(useVariablesStore.getState().variables).toEqual([
      { id: "1", name: "index", value: "products", overrides: { local: "orders", prod: "orders-v2" } },
      { id: "2", name: "size", value: "3", overrides: { local: "50" } },
    ]);
    expect(useNoticeStore.getState().message).toBe("Variables saved");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("asks before discarding edits and closes directly when unchanged", async () => {
    const { onClose, user, inputs } = setup();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    onClose.mockClear();

    await user.type(inputs()[1], "x");
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("Discard your unsaved changes?")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByText("Discard your unsaved changes?")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("blocks saving duplicate or invalid names", async () => {
    const { onClose, user, inputs } = setup();
    await user.click(screen.getByRole("button", { name: "+ Add variable" }));
    await user.type(inputs()[6], "size");
    expect(screen.getByText('"size" is already defined above')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    await user.clear(inputs()[6]);
    await user.type(inputs()[6], "bad name");
    expect(screen.getByText(/Use letters, digits/)).toBeTruthy();
    expect(useVariablesStore.getState().variables).toEqual(vars);
    expect(useNoticeStore.getState().message).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("offers a first variable from the empty state", async () => {
    const { user, inputs } = setup([]);
    await user.click(screen.getByRole("button", { name: "Add your first variable" }));
    expect(inputs()).toHaveLength(3);
    expect(document.activeElement).toBe(inputs()[0]);
  });

  it("is modal, takes focus when it opens and keeps Tab inside", async () => {
    const { user } = setup();
    const dialog = screen.getByRole("dialog", { name: "Variables" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(dialog);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" }));
  });

  it("keeps focus on the discard question when a click outside raises it", async () => {
    const { user, inputs } = setup();
    await user.type(inputs()[1], "x");
    await user.click(document.querySelector(".modal-backdrop")!);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep editing" }));
  });
});
