import { afterEach, vi } from "vitest";
import { create, createStore, resetAllStores } from "./zustandMock";

vi.mock("zustand", async () => ({
  ...(await vi.importActual<typeof import("zustand")>("zustand")),
  create,
  createStore,
}));

// Test files pick their environment with `// @vitest-environment jsdom`, so this file runs in node too.
if (typeof window === "undefined") {
  afterEach(() => {
    resetAllStores();
  });
} else {
  // The theme helper reads matchMedia at import time; jsdom does not provide it.
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;

  const { cleanup } = await import("@testing-library/react");
  afterEach(async () => {
    cleanup();
    // Stores first: resetting may write to storage, which is cleared right after.
    resetAllStores();
    // Persistence writes are asynchronous; let them land so the clear below removes them too.
    await new Promise((resolve) => setTimeout(resolve));
    localStorage.clear();
  });
}
