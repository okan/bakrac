// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SplitPane } from "./SplitPane";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const setup = () => {
  render(<SplitPane left={<div>left</div>} right={<div>right</div>} storageKey="test-split" />);
  return screen.getByRole("slider", { name: "Console panel width" });
};

describe("SplitPane", () => {
  it("resizes with the keyboard and remembers the ratio", async () => {
    const user = userEvent.setup();
    const slider = setup();
    expect(slider.getAttribute("aria-valuenow")).toBe("50");
    slider.focus();
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(slider.getAttribute("aria-valuenow")).toBe("56");
    expect(localStorage.getItem("test-split")).toBe("0.56");
    await user.keyboard("{Home}");
    expect(slider.getAttribute("aria-valuenow")).toBe("15");
    await user.keyboard("{ArrowLeft}");
    expect(slider.getAttribute("aria-valuenow")).toBe("15");
    await user.keyboard("{End}");
    expect(slider.getAttribute("aria-valuetext")).toBe("Console 85%");
  });

  it("restores a saved ratio and ignores out-of-range values", () => {
    localStorage.setItem("test-split", "0.3");
    expect(setup().getAttribute("aria-valuenow")).toBe("30");
    cleanup();
    localStorage.setItem("test-split", "2");
    expect(setup().getAttribute("aria-valuenow")).toBe("50");
  });

  it("follows the mouse while dragging and saves on release", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 500,
      width: 1000,
      height: 500,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const slider = setup();
    fireEvent.mouseDown(slider);
    expect(slider.className).toContain("active");
    fireEvent.mouseMove(window, { clientX: 300 });
    expect(slider.getAttribute("aria-valuenow")).toBe("30");
    fireEvent.mouseMove(window, { clientX: 990 });
    expect(slider.getAttribute("aria-valuenow")).toBe("85");
    fireEvent.mouseUp(window);
    expect(slider.className).not.toContain("active");
    expect(localStorage.getItem("test-split")).toBe("0.85");
  });

  it("ignores mouse moves while the layout has no width", () => {
    const slider = setup();
    fireEvent.mouseDown(slider);
    fireEvent.mouseMove(window, { clientX: 300 });
    expect(slider.getAttribute("aria-valuenow")).toBe("50");
    fireEvent.mouseUp(window);
  });
});
