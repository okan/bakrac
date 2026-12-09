// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { hydrateSaved, useSavedStore } from "./store";

describe("saved requests store", () => {
  it("replaces a request saved under the same name", () => {
    expect(useSavedStore.getState().save("Orders", "GET /orders")).toEqual({ replaced: false });
    expect(useSavedStore.getState().save("Orders", "GET /orders/_count")).toEqual({ replaced: true });
    expect(useSavedStore.getState().savedQueries).toHaveLength(1);
    expect(useSavedStore.getState().savedQueries[0].text).toBe("GET /orders/_count");
  });

  it("matches names without case or surrounding spaces", () => {
    useSavedStore.getState().save("Orders", "GET /a");
    expect(useSavedStore.getState().save("  orders ", "GET /b")).toEqual({ replaced: true });
  });

  it("renames and removes", () => {
    useSavedStore.getState().save("Orders", "GET /orders");
    const { id } = useSavedStore.getState().savedQueries[0];
    useSavedStore.getState().rename(id, " Sales ");
    expect(useSavedStore.getState().savedQueries[0].name).toBe("Sales");
    useSavedStore.getState().remove(id);
    expect(useSavedStore.getState().savedQueries).toEqual([]);
  });

  it("loads stored requests and writes changes under its key", async () => {
    localStorage.setItem(
      "bakrac:savedQueries",
      JSON.stringify([{ id: "s", name: "Old", text: "GET /", createdAt: 1, updatedAt: 1 }]),
    );
    await hydrateSaved();
    expect(useSavedStore.getState().savedQueries.map((q) => q.name)).toEqual(["Old"]);
    useSavedStore.getState().remove("s");
    await vi.waitFor(() => expect(localStorage.getItem("bakrac:savedQueries")).toBe("[]"));
  });
});
