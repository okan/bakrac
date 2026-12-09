// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { hydrateVariables, useVariablesStore } from "./store";

describe("variables store", () => {
  it("drops a deleted connection's overrides", () => {
    useVariablesStore.setState({ variables: [{ id: "v", name: "idx", value: "a", overrides: { c1: "b", c2: "c" } }] });
    useVariablesStore.getState().removeConnectionOverrides("c1");
    expect(useVariablesStore.getState().variables[0].overrides).toEqual({ c2: "c" });
  });

  it("loads stored variables and writes changes under its key", async () => {
    localStorage.setItem("bakrac:variables", JSON.stringify([{ id: "v", name: "idx", value: "a" }]));
    await hydrateVariables();
    expect(useVariablesStore.getState().variables).toHaveLength(1);
    useVariablesStore.getState().setVariables([]);
    await vi.waitFor(() => expect(localStorage.getItem("bakrac:variables")).toBe("[]"));
  });
});
