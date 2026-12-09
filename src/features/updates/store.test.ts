import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AvailableUpdate } from "@/platform/updater";

const findUpdate = vi.fn<() => Promise<AvailableUpdate | null>>();
const restartApp = vi.fn<() => Promise<void>>();
vi.mock("@/platform/updater", () => ({
  findUpdate: () => findUpdate(),
  restartApp: () => restartApp(),
}));
const { useUpdatesStore } = await import("./store");

const store = () => useUpdatesStore.getState();
const kind = () => store().status.kind;

/** A promise settled from the test, for looking at the state while something is still under way. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const update = (install: AvailableUpdate["install"] = () => Promise.resolve()): AvailableUpdate => ({
  version: "0.2.0",
  install: vi.fn(install),
});

/** Every status the store goes through from now on. */
function statuses() {
  const seen: string[] = [];
  useUpdatesStore.subscribe((s) => seen.push(s.status.kind));
  return seen;
}

beforeEach(() => {
  findUpdate.mockReset();
  restartApp.mockReset().mockResolvedValue(undefined);
});

describe("a quiet check", () => {
  it("shows nothing when there is no update", async () => {
    findUpdate.mockResolvedValue(null);
    const seen = statuses();
    await store().check({ quiet: true });
    expect(seen).toEqual([]);
    expect(kind()).toBe("idle");
  });

  it("shows nothing when the check fails", async () => {
    findUpdate.mockRejectedValue(new Error("offline"));
    const seen = statuses();
    await store().check({ quiet: true });
    expect(seen).toEqual([]);
  });

  it("offers the update it finds", async () => {
    const found = update();
    findUpdate.mockResolvedValue(found);
    await store().check({ quiet: true });
    expect(store().status).toEqual({ kind: "available", update: found });
  });
});

describe("a check the user asked for", () => {
  it("says that it is checking, then that the app is up to date", async () => {
    const answer = deferred<AvailableUpdate | null>();
    findUpdate.mockReturnValue(answer.promise);
    const checking = store().check();
    expect(kind()).toBe("checking");
    answer.resolve(null);
    await checking;
    expect(kind()).toBe("current");
  });

  it("offers the update it finds", async () => {
    const found = update();
    findUpdate.mockResolvedValue(found);
    await store().check();
    expect(store().status).toEqual({ kind: "available", update: found });
  });

  it.each([
    ["an Error", new Error("offline"), "offline"],
    ["the plugin's text", "error sending request", "error sending request"],
  ])("reports the failure given as %s", async (_form, failure, message) => {
    findUpdate.mockRejectedValue(failure);
    await store().check();
    expect(store().status).toEqual({ kind: "checkFailed", message });
  });

  it("does not start a second check while one is under way", async () => {
    const answer = deferred<AvailableUpdate | null>();
    findUpdate.mockReturnValue(answer.promise);
    const first = store().check();
    await store().check();
    answer.resolve(null);
    await first;
    expect(findUpdate).toHaveBeenCalledTimes(1);
  });
});

describe("install", () => {
  it("downloads, saves what is unsaved, then restarts", async () => {
    const order: string[] = [];
    const found = update(() => {
      order.push("install");
      return Promise.resolve();
    });
    findUpdate.mockResolvedValue(found);
    restartApp.mockImplementation(() => {
      order.push("restart");
      return Promise.resolve();
    });
    await store().check();
    await store().install(() => {
      order.push("save");
      return Promise.resolve();
    });
    expect(order).toEqual(["install", "save", "restart"]);
  });

  it("shows the download's progress while it runs", async () => {
    const done = deferred<void>();
    let progress!: (fraction: number) => void;
    const found = update((onProgress) => {
      progress = onProgress;
      return done.promise;
    });
    findUpdate.mockResolvedValue(found);
    await store().check();
    const installing = store().install(() => Promise.resolve());
    expect(store().status).toEqual({ kind: "installing", update: found, progress: null });
    progress(0.5);
    expect(store().status).toEqual({ kind: "installing", update: found, progress: 0.5 });
    done.resolve();
    await installing;
  });

  it("keeps the update on offer when installing fails, and does not restart", async () => {
    const found = update(() => Promise.reject(new Error("signature mismatch")));
    findUpdate.mockResolvedValue(found);
    await store().check();
    const save = vi.fn(() => Promise.resolve());
    await store().install(save);
    expect(store().status).toEqual({ kind: "installFailed", update: found, message: "signature mismatch" });
    expect(save).not.toHaveBeenCalled();
    expect(restartApp).not.toHaveBeenCalled();
  });

  it("can be tried again after a failure", async () => {
    let attempt = 0;
    const found = update(() => (attempt++ === 0 ? Promise.reject(new Error("offline")) : Promise.resolve()));
    findUpdate.mockResolvedValue(found);
    await store().check();
    await store().install(() => Promise.resolve());
    await store().install(() => Promise.resolve());
    expect(restartApp).toHaveBeenCalledTimes(1);
  });

  it("does nothing when no update is on offer", async () => {
    await store().install(() => Promise.resolve());
    expect(kind()).toBe("idle");
    expect(restartApp).not.toHaveBeenCalled();
  });

  it("is not interrupted by a check", async () => {
    const done = deferred<void>();
    const found = update(() => done.promise);
    findUpdate.mockResolvedValue(found);
    await store().check();
    const installing = store().install(() => Promise.resolve());
    await store().check();
    expect(kind()).toBe("installing");
    expect(findUpdate).toHaveBeenCalledTimes(1);
    done.resolve();
    await installing;
  });
});

describe("dismiss", () => {
  it("puts an offered update away", async () => {
    findUpdate.mockResolvedValue(update());
    await store().check();
    store().dismiss();
    expect(kind()).toBe("idle");
  });

  it("leaves a running install alone", async () => {
    const done = deferred<void>();
    findUpdate.mockResolvedValue(update(() => done.promise));
    await store().check();
    const installing = store().install(() => Promise.resolve());
    store().dismiss();
    expect(kind()).toBe("installing");
    done.resolve();
    await installing;
  });
});
