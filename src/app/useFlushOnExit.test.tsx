// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

let beforeQuit: (() => Promise<void>) | null = null;
vi.mock("@/platform/backend", () => ({
  isTauri: false,
  onQuitRequested: (cb: () => Promise<void>) => {
    beforeQuit = cb;
    return Promise.resolve(() => {});
  },
}));
const { makeDebouncedSaver } = await import("@/platform/storage");
const { useFlushOnExit } = await import("./useFlushOnExit");

describe("useFlushOnExit", () => {
  it("saves content typed within the debounce when the page is hidden", async () => {
    const saver = makeDebouncedSaver<string>("editorContent", 10_000);
    renderHook(() => useFlushOnExit(saver.flush));
    saver.save("GET /typed-just-now");
    window.dispatchEvent(new Event("pagehide"));
    await vi.waitFor(() => expect(localStorage.getItem("bakrac:editorContent")).toBe('"GET /typed-just-now"'));
  });

  it("saves before quitting when the backend asks", async () => {
    beforeQuit = null;
    const saver = makeDebouncedSaver<string>("editorContent", 10_000);
    renderHook(() => useFlushOnExit(saver.flush));
    saver.save("GET /before-quit");
    await vi.waitFor(() => expect(beforeQuit).not.toBeNull());
    const done = beforeQuit!();
    expect(localStorage.getItem("bakrac:editorContent")).toBeNull();
    await done;
    expect(localStorage.getItem("bakrac:editorContent")).toBe('"GET /before-quit"');
  });

  it("stops listening after unmount", async () => {
    const saver = makeDebouncedSaver<string>("editorContent", 10_000);
    const { unmount } = renderHook(() => useFlushOnExit(saver.flush));
    unmount();
    saver.save("GET /after-unmount");
    window.dispatchEvent(new Event("pagehide"));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("beforeunload"));
    await new Promise((r) => setTimeout(r, 10));
    expect(localStorage.getItem("bakrac:editorContent")).toBeNull();
  });
});
