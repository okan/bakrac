// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfirmCloseDialog } from "./ConfirmCloseDialog";
import { useTabsStore } from "./store";

describe("ConfirmCloseDialog", () => {
  it("focuses Cancel and closes the tab only after confirmation", async () => {
    const user = userEvent.setup();
    const first = useTabsStore.getState().activeTabId;
    useTabsStore.getState().addTab();
    useTabsStore.getState().requestClose(first);
    const { rerender } = render(<ConfirmCloseDialog />);

    expect(screen.getByRole("dialog", { name: "Close Untitled 1?" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useTabsStore.getState().editorTabs).toHaveLength(2);

    useTabsStore.getState().requestClose(first);
    rerender(<ConfirmCloseDialog />);
    await user.click(screen.getByRole("button", { name: /^Close$/ }));
    expect(useTabsStore.getState().editorTabs.map((tab) => tab.id)).not.toContain(first);
  });
});
