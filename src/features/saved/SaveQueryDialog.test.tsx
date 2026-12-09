// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SaveQueryDialog } from "./SaveQueryDialog";
import { useNoticeStore } from "@/shared/notices";
import { useSavedStore } from "./store";

const text = "PUT /logs\n\nGET /logs/_search";

function setup(suggestedName = "Shipped orders") {
  const onClose = vi.fn();
  useSavedStore.setState({
    savedQueries: [{ id: "1", name: "Cluster health", text: "GET _cluster/health", createdAt: 1, updatedAt: 1 }],
  });
  render(<SaveQueryDialog text={text} suggestedName={suggestedName} onClose={onClose} />);
  return {
    onClose,
    user: userEvent.setup(),
    input: screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }),
  };
}

const names = () => useSavedStore.getState().savedQueries.map((q) => q.name);

describe("SaveQueryDialog", () => {
  it("suggests a selected name and previews the whole text", () => {
    const { input } = setup();
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, "Shipped orders".length]);
    expect(screen.getByText("Save 2 requests")).toBeTruthy();
    expect(document.querySelector(".save-preview")?.textContent).toBe("PUT /logs\n\nGET /logs/_search");
  });

  it("saves under the typed name with Enter", async () => {
    const { onClose, user } = setup();
    await user.keyboard("Logs setup{Enter}");
    expect(useSavedStore.getState().savedQueries).toContainEqual(expect.objectContaining({ name: "Logs setup", text }));
    expect(useNoticeStore.getState().message).toBe("Saved “Logs setup”");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("says when an existing request will be replaced", async () => {
    const { input, onClose, user } = setup();
    await user.clear(input);
    await user.type(input, "cluster HEALTH");
    expect(screen.getByText(/Replaces the saved request/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect(useSavedStore.getState().savedQueries).toEqual([
      expect.objectContaining({ id: "1", name: "cluster HEALTH", text }),
    ]);
    expect(useNoticeStore.getState().message).toBe("Updated “cluster HEALTH”");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("needs a name and cancels with Escape", async () => {
    const { input, onClose, user } = setup();
    await user.clear(input);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    await user.keyboard("{Enter}");
    expect(names()).toEqual(["Cluster health"]);
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    expect(names()).toEqual(["Cluster health"]);
  });

  it("is modal and keeps Tab inside", async () => {
    const { input, user } = setup();
    expect(screen.getByRole("dialog", { name: "Save request" }).getAttribute("aria-modal")).toBe("true");
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Save" }));
    await user.tab();
    expect(document.activeElement).toBe(input);
  });
});
