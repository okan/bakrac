import { describe, expect, it } from "vitest";
import { useOverlayStore } from "./overlays";

describe("overlay store", () => {
  it("starts closed on the history tab", () => {
    expect(useOverlayStore.getState()).toMatchObject({
      connections: false,
      variables: false,
      drawer: false,
      drawerTab: "history",
      saveDraft: null,
    });
  });

  it("applies a patch and leaves the rest alone", () => {
    useOverlayStore.getState().set({ drawer: true, drawerTab: "saved" });
    useOverlayStore.getState().set({ saveDraft: { text: "GET /", suggestedName: "Root" } });
    expect(useOverlayStore.getState()).toMatchObject({
      drawer: true,
      drawerTab: "saved",
      connections: false,
      saveDraft: { text: "GET /", suggestedName: "Root" },
    });
  });
});
