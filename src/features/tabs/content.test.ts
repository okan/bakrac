import { describe, expect, it } from "vitest";
import { tabHasContent } from "./content";

describe("tabHasContent", () => {
  it("treats blank text as empty", () => {
    expect(tabHasContent("")).toBe(false);
    expect(tabHasContent("  \n\t")).toBe(false);
  });

  it("treats any request text as content", () => {
    expect(tabHasContent("GET /")).toBe(true);
  });
});
