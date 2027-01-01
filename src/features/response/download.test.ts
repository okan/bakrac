import { describe, expect, it } from "vitest";
import { responseFileName } from "./download";

describe("responseFileName", () => {
  it("uses the path and a timestamp", () => {
    expect(responseFileName("/orders/_search", new Date("2027-01-01T21:06:07"))).toBe(
      "orders-_search-20270101-210607.json",
    );
  });

  it("falls back when the path is empty", () => {
    expect(responseFileName(undefined, new Date("2027-01-01T00:00:00"))).toBe("response-20270101-000000.json");
  });
});
