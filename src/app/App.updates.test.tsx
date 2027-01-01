// @vitest-environment jsdom
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import type { AvailableUpdate } from "@/platform/updater";

vi.mock("@/platform/backend", () => ({
  isTauri: false,
  esRequest: () => Promise.reject(new Error("no cluster in this test")),
  onQuitRequested: async () => () => {},
  keychainSet: async () => {},
  keychainDelete: async () => {},
  saveResponse: async () => false,
}));
const findUpdate = vi.fn<() => Promise<AvailableUpdate | null>>();
const restartApp = vi.fn<() => Promise<void>>();
vi.mock("@/platform/updater", () => ({
  updatesSupported: true,
  findUpdate: () => findUpdate(),
  restartApp: () => restartApp(),
  openReleaseNotes: async () => {},
}));
const { default: App } = await import("./App");

beforeEach(() => {
  findUpdate.mockReset().mockResolvedValue(null);
  restartApp.mockReset().mockResolvedValue(undefined);
  // jsdom has no layout; CodeMirror only needs these to exist.
  document.createRange = () => {
    const range = new Range();
    range.getBoundingClientRect = () => new DOMRect();
    range.getClientRects = () =>
      ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
    return range;
  };
});

/** The app once it is up: the console's editor is created in an effect after loading. */
async function started(app = <App />) {
  render(app);
  return waitFor(() => {
    const el = document.querySelector<HTMLElement>(".pane-left .cm-editor");
    const view = el && EditorView.findFromDOM(el);
    if (!view) throw new Error("The console is not there yet");
    return view;
  });
}
const button = (name: string) => screen.getByRole("button", { name });
const openSettings = () => userEvent.click(button("Settings"));

describe("the check when the app starts", () => {
  it("runs once and shows nothing when there is no update", async () => {
    await started(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    expect(findUpdate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows nothing when it fails", async () => {
    findUpdate.mockRejectedValue("error sending request");
    await started();
    expect(findUpdate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("does not run when it is turned off", async () => {
    localStorage.setItem("bakrac:checkForUpdates", "false");
    await started();
    expect(findUpdate).not.toHaveBeenCalled();
  });

  it("offers the update it finds; a click installs it, and the editor's text is saved before the restart", async () => {
    const install = vi.fn(() => Promise.resolve());
    findUpdate.mockResolvedValue({ version: "0.2.0", install });
    let savedAtRestart: string | null = null;
    restartApp.mockImplementation(() => {
      savedAtRestart = localStorage.getItem("bakrac:editorTabs");
      return Promise.resolve();
    });
    const view = await started();
    await screen.findByText("Bakrac 0.2.0 is available.");
    expect(install).not.toHaveBeenCalled();
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "GET /typed-just-now" } });
    await userEvent.click(button("Install and restart"));
    await waitFor(() => expect(restartApp).toHaveBeenCalledTimes(1));
    expect(install).toHaveBeenCalledTimes(1);
    expect(savedAtRestart).toContain("GET /typed-just-now");
  });
});

describe("the Settings menu", () => {
  it("checks on demand and says when the app is up to date", async () => {
    await started();
    await openSettings();
    await userEvent.click(button("Check for updates"));
    await screen.findByText("Bakrac is up to date.");
    expect(findUpdate).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Check for updates" })).toBeNull();
  });

  it("says why a check on demand failed", async () => {
    await started();
    findUpdate.mockRejectedValue("error sending request");
    await openSettings();
    await userEvent.click(button("Check for updates"));
    await screen.findByText("Could not check for updates.");
    expect(screen.getByRole("status").textContent).toContain("error sending request");
  });

  it("offers the update a check on demand finds", async () => {
    await started();
    findUpdate.mockResolvedValue({ version: "0.2.0", install: () => Promise.resolve() });
    await openSettings();
    await userEvent.click(button("Check for updates"));
    await screen.findByText("Bakrac 0.2.0 is available.");
  });

  it("turns the check at start off and on, and keeps the choice", async () => {
    await started();
    await openSettings();
    const toggle = button("Check when Bakrac starts");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => expect(localStorage.getItem("bakrac:checkForUpdates")).toBe("false"));
    await userEvent.click(toggle);
    await waitFor(() => expect(localStorage.getItem("bakrac:checkForUpdates")).toBe("true"));
  });
});
