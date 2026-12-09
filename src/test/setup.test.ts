import { describe, expect, it } from "vitest";
import { createStore } from "zustand";

// Node environment on purpose: the setup file must reset stores here too.
const store = createStore<{ count: number }>(() => ({ count: 0 }));

describe("store reset between tests", () => {
  it("lets a test change a store", () => {
    store.setState({ count: 5 });
    expect(store.getState().count).toBe(5);
  });

  it("starts the next test from the initial state", () => {
    expect(store.getState().count).toBe(0);
  });
});
