// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Toast } from "./Toast";
import { useNoticeStore } from "./notices";

describe("Toast", () => {
  it("shows nothing without a notice and the message when there is one", () => {
    const { container } = render(<Toast />);
    expect(container.innerHTML).toBe("");
    act(() => useNoticeStore.setState({ message: "Copied as cURL" }));
    expect(screen.getByText("Copied as cURL").className).toBe("toast");
  });
});
