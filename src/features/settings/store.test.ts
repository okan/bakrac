// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_REQUEST_TIMEOUT_MS, hydrateSettings, REQUEST_TIMEOUT_CHOICES, useSettingsStore } from "./store";

describe("settings store", () => {
  it("starts from the defaults when nothing is stored", async () => {
    await hydrateSettings();
    expect(useSettingsStore.getState()).toMatchObject({
      theme: "system",
      requestTimeoutMs: 120_000,
      checkForUpdates: true,
    });
    expect(REQUEST_TIMEOUT_CHOICES).toEqual([0, 30_000, 60_000, DEFAULT_REQUEST_TIMEOUT_MS, 300_000]);
  });

  it("loads a damaged timeout as the default and applies the stored theme", async () => {
    localStorage.setItem("bakrac:requestTimeoutMs", JSON.stringify(null));
    localStorage.setItem("bakrac:theme", JSON.stringify("dark"));
    await hydrateSettings();
    expect(useSettingsStore.getState().requestTimeoutMs).toBe(120_000);
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("stores the chosen timeout under its key", async () => {
    await hydrateSettings();
    useSettingsStore.getState().setRequestTimeoutMs(30_000);
    await vi.waitFor(() => expect(localStorage.getItem("bakrac:requestTimeoutMs")).toBe("30000"));
  });

  it("stores the choice not to look for updates when the app starts", async () => {
    await hydrateSettings();
    useSettingsStore.getState().setCheckForUpdates(false);
    await vi.waitFor(() => expect(localStorage.getItem("bakrac:checkForUpdates")).toBe("false"));
  });

  it("loads that choice, and a damaged one as the default", async () => {
    localStorage.setItem("bakrac:checkForUpdates", JSON.stringify(false));
    await hydrateSettings();
    expect(useSettingsStore.getState().checkForUpdates).toBe(false);
    localStorage.setItem("bakrac:checkForUpdates", JSON.stringify("no"));
    await hydrateSettings();
    expect(useSettingsStore.getState().checkForUpdates).toBe(true);
  });

  it("applies and stores the chosen theme", async () => {
    await hydrateSettings();
    useSettingsStore.getState().setTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    await vi.waitFor(() => expect(localStorage.getItem("bakrac:theme")).toBe('"light"'));
  });
});
