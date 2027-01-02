import { describe, expect, it } from "vitest";
import { tabDisplayTitle, untitledTabTitle } from "./title";

describe("untitled tab titles", () => {
  it("numbers tabs from 1", () => {
    expect(untitledTabTitle(0)).toBe("Untitled 1");
    expect(untitledTabTitle(1)).toBe("Untitled 2");
  });

  it("keeps a renamed title and otherwise uses the number", () => {
    expect(tabDisplayTitle({ title: "Orders", titleLocked: true }, 0)).toBe("Orders");
    expect(tabDisplayTitle({ title: "GET /orders/_search", titleLocked: false }, 1)).toBe("Untitled 2");
  });
});
