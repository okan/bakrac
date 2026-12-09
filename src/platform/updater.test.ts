import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type DownloadEvent =
  | { event: "Started"; data: { contentLength?: number } }
  | { event: "Progress"; data: { chunkLength: number } }
  | { event: "Finished" };

const check = vi.fn();
const invoke = vi.fn();
vi.mock("@tauri-apps/plugin-updater", () => ({ check: (...a: unknown[]) => check(...a) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

/** The module as it loads in the installed app, in a browser, or under the dev server. */
async function updater(isTauri: boolean, { dev = false } = {}) {
  vi.resetModules();
  vi.doMock("./backend", () => ({ isTauri }));
  vi.stubEnv("DEV", dev);
  return import("./updater");
}

/** What the plugin's `check()` resolves to, with a download that plays the given events. */
const offered = (version: string, events: DownloadEvent[] = []) => ({
  version,
  downloadAndInstall: vi.fn((onEvent: (e: DownloadEvent) => void) => {
    events.forEach(onEvent);
    return Promise.resolve();
  }),
});

beforeEach(() => {
  check.mockReset();
  invoke.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("findUpdate", () => {
  it("finds nothing outside Tauri and never asks the plugin", async () => {
    const { findUpdate } = await updater(false);
    await expect(findUpdate()).resolves.toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it("finds nothing in a development run and never asks the plugin", async () => {
    const { findUpdate } = await updater(true, { dev: true });
    await expect(findUpdate()).resolves.toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it("finds nothing when the feed offers no newer version", async () => {
    check.mockResolvedValue(null);
    const { findUpdate } = await updater(true);
    await expect(findUpdate()).resolves.toBeNull();
  });

  it("gives the version of the update the feed offers", async () => {
    check.mockResolvedValue(offered("0.2.0"));
    const { findUpdate } = await updater(true);
    await expect(findUpdate()).resolves.toMatchObject({ version: "0.2.0" });
  });

  it("gives up on a feed that does not answer", async () => {
    check.mockResolvedValue(null);
    const { findUpdate } = await updater(true);
    await findUpdate();
    expect(check).toHaveBeenCalledWith({ timeout: expect.any(Number) });
  });

  it("passes the plugin's failure on", async () => {
    check.mockRejectedValue("error sending request");
    const { findUpdate } = await updater(true);
    await expect(findUpdate()).rejects.toBe("error sending request");
  });
});

describe("install", () => {
  it("reports how much of the download has arrived", async () => {
    const update = offered("0.2.0", [
      { event: "Started", data: { contentLength: 200 } },
      { event: "Progress", data: { chunkLength: 50 } },
      { event: "Progress", data: { chunkLength: 50 } },
      { event: "Finished" },
    ]);
    check.mockResolvedValue(update);
    const { findUpdate } = await updater(true);
    const onProgress = vi.fn();
    await (await findUpdate())!.install(onProgress);
    expect(update.downloadAndInstall).toHaveBeenCalledTimes(1);
    expect(onProgress.mock.calls).toEqual([[0.25], [0.5]]);
  });

  it("reports no progress for a download of unknown size", async () => {
    check.mockResolvedValue(
      offered("0.2.0", [
        { event: "Started", data: {} },
        { event: "Progress", data: { chunkLength: 50 } },
      ]),
    );
    const { findUpdate } = await updater(true);
    const onProgress = vi.fn();
    await (await findUpdate())!.install(onProgress);
    expect(onProgress).not.toHaveBeenCalled();
  });
});

describe("the backend's part", () => {
  it("restarts the app", async () => {
    invoke.mockResolvedValue(undefined);
    const { restartApp } = await updater(true);
    await restartApp();
    expect(invoke).toHaveBeenCalledWith("restart_now");
  });

  it("opens the notes of a release by its version", async () => {
    invoke.mockResolvedValue(undefined);
    const { openReleaseNotes } = await updater(true);
    await openReleaseNotes("0.2.0");
    expect(invoke).toHaveBeenCalledWith("open_release_notes", { version: "0.2.0" });
  });
});

describe("updatesSupported", () => {
  it("is true in the installed app only", async () => {
    expect((await updater(true)).updatesSupported).toBe(true);
    expect((await updater(false)).updatesSupported).toBe(false);
    expect((await updater(true, { dev: true })).updatesSupported).toBe(false);
  });
});
