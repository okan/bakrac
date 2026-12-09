import { describe, expect, it } from "vitest";
import { resolveValues } from "./variables";

describe("resolveValues", () => {
  it("prefers a non-empty per-connection override", () => {
    const vars = [
      { id: "1", name: "index", value: "orders", overrides: { a: "orders-prod", b: "" } },
      { id: "2", name: "bad name", value: "x" },
    ];
    expect(resolveValues(vars, "a").get("index")).toBe("orders-prod");
    expect(resolveValues(vars, "b").get("index")).toBe("orders");
    expect(resolveValues(vars, null).get("index")).toBe("orders");
    expect(resolveValues(vars, "a").has("bad name")).toBe(false);
  });
});

describe("applyVariableEdits", async () => {
  const { applyVariableEdits, removeConnectionOverrides } = await import("./variables");
  const previous = [
    { id: "1", name: "index", value: "products", overrides: { local: "orders", prod: "orders-v2" } },
    { id: "2", name: "size", value: "3" },
  ];
  it("sets and clears only the active connection's override", () => {
    const next = applyVariableEdits(
      previous,
      [
        { id: "1", name: " index ", value: "products", override: "" },
        { id: "2", name: "size", value: "3", override: "50" },
      ],
      "local",
    );
    expect(next).toEqual([
      { id: "1", name: "index", value: "products", overrides: { prod: "orders-v2" } },
      { id: "2", name: "size", value: "3", overrides: { local: "50" } },
    ]);
  });
  it("keeps every override when no connection is active", () => {
    const next = applyVariableEdits(previous, [{ id: "1", name: "index", value: "x", override: "" }], null);
    expect(next[0].overrides).toEqual({ local: "orders", prod: "orders-v2" });
  });
  it("drops a deleted connection's overrides", () => {
    expect(removeConnectionOverrides(previous, "local")).toEqual([
      { id: "1", name: "index", value: "products", overrides: { prod: "orders-v2" } },
      { id: "2", name: "size", value: "3" },
    ]);
    expect(removeConnectionOverrides([{ id: "1", name: "a", value: "", overrides: { x: "1" } }], "x")).toEqual([
      { id: "1", name: "a", value: "" },
    ]);
  });
});
