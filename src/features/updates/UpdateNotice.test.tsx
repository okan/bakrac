// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AvailableUpdate } from "@/platform/updater";

const openReleaseNotes = vi.fn<(version: string) => Promise<void>>();
const restartApp = vi.fn<() => Promise<void>>();
vi.mock("@/platform/updater", () => ({
  findUpdate: () => Promise.resolve(null),
  restartApp: () => restartApp(),
  openReleaseNotes: (version: string) => openReleaseNotes(version),
}));
const { UpdateNotice } = await import("./UpdateNotice");
const { useUpdatesStore } = await import("./store");

const update = (install: AvailableUpdate["install"] = () => Promise.resolve()): AvailableUpdate => ({
  version: "0.2.0",
  install: vi.fn(install),
});
const beforeRestart = vi.fn(() => Promise.resolve());
const show = (status: ReturnType<typeof useUpdatesStore.getState>["status"]) => {
  useUpdatesStore.setState({ status });
  return render(<UpdateNotice beforeRestart={beforeRestart} />);
};
const button = (name: string) => screen.getByRole("button", { name });
const notice = () => screen.getByRole("status").textContent;

beforeEach(() => {
  beforeRestart.mockClear();
  openReleaseNotes.mockReset().mockResolvedValue(undefined);
  restartApp.mockReset().mockResolvedValue(undefined);
});

describe("UpdateNotice", () => {
  it("shows nothing while there is nothing to say", () => {
    const { container } = show({ kind: "idle" });
    expect(container.innerHTML).toBe("");
  });

  it("is a status message, not a dialog", () => {
    show({ kind: "available", update: update() });
    expect(notice()).toContain("Bakrac 0.2.0 is available");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says that a check is under way", () => {
    show({ kind: "checking" });
    expect(notice()).toContain("Checking for updates…");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says that the app is up to date, and can be closed", async () => {
    show({ kind: "current" });
    expect(notice()).toContain("Bakrac is up to date");
    await userEvent.click(button("Close"));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says why a check failed, and can be closed", async () => {
    show({ kind: "checkFailed", message: "error sending request" });
    expect(notice()).toContain("Could not check for updates");
    expect(notice()).toContain("error sending request");
    await userEvent.click(button("Close"));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("opens the release notes of the offered version", async () => {
    show({ kind: "available", update: update() });
    await userEvent.click(button("Release notes"));
    expect(openReleaseNotes).toHaveBeenCalledWith("0.2.0");
  });

  it("installs only when asked to: saving first, then restarting", async () => {
    const found = update();
    show({ kind: "available", update: found });
    expect(found.install).not.toHaveBeenCalled();
    await userEvent.click(button("Install and restart"));
    expect(found.install).toHaveBeenCalledTimes(1);
    expect(beforeRestart).toHaveBeenCalledTimes(1);
    expect(restartApp).toHaveBeenCalledTimes(1);
    expect(beforeRestart.mock.invocationCallOrder[0]).toBeLessThan(restartApp.mock.invocationCallOrder[0]);
  });

  it("puts the offer away until the next check", async () => {
    show({ kind: "available", update: update() });
    await userEvent.click(button("Later"));
    expect(screen.queryByRole("status")).toBeNull();
    expect(restartApp).not.toHaveBeenCalled();
  });

  it("shows how far the download is and offers nothing to press meanwhile", () => {
    const found = update();
    const { rerender } = show({ kind: "installing", update: found, progress: null });
    expect(notice()).toContain("Downloading Bakrac 0.2.0…");
    expect(screen.queryByRole("button")).toBeNull();
    useUpdatesStore.setState({ status: { kind: "installing", update: found, progress: 0.456 } });
    rerender(<UpdateNotice beforeRestart={beforeRestart} />);
    expect(notice()).toContain("Downloading Bakrac 0.2.0… 46%");
  });

  it("says why installing failed and lets it be tried again", async () => {
    const found = update();
    show({ kind: "installFailed", update: found, message: "signature mismatch" });
    expect(notice()).toContain("Could not install Bakrac 0.2.0");
    expect(notice()).toContain("signature mismatch");
    await userEvent.click(button("Try again"));
    expect(found.install).toHaveBeenCalledTimes(1);
    expect(restartApp).toHaveBeenCalledTimes(1);
  });
});
