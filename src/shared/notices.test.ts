import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notify, useNoticeStore } from "./notices";

const message = () => useNoticeStore.getState().message;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("notices", () => {
  it("clears a notice after 2200 ms", () => {
    notify("Saved");
    expect(message()).toBe("Saved");
    vi.advanceTimersByTime(2199);
    expect(message()).toBe("Saved");
    vi.advanceTimersByTime(1);
    expect(message()).toBeNull();
  });

  it("restarts the time when a new notice arrives", () => {
    notify("First");
    vi.advanceTimersByTime(2000);
    notify("Second");
    vi.advanceTimersByTime(2199);
    expect(message()).toBe("Second");
    vi.advanceTimersByTime(1);
    expect(message()).toBeNull();
  });

  it("keeps the first notice's time when the same notice is shown again", () => {
    notify("Copied as cURL");
    vi.advanceTimersByTime(1000);
    notify("Copied as cURL");
    vi.advanceTimersByTime(1199);
    expect(message()).toBe("Copied as cURL");
    vi.advanceTimersByTime(1);
    expect(message()).toBeNull();
  });
});
