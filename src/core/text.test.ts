import { describe, expect, it } from "vitest";
import { describeDuration, stripTrailingSlashes } from "./text";

describe("text helpers", () => {
  it("describes durations like the backend's timeout errors", () => {
    expect(describeDuration(120_000)).toBe("2 min");
    expect(describeDuration(30_000)).toBe("30 s");
    expect(describeDuration(90_000)).toBe("90 s");
    expect(describeDuration(200)).toBe("200 ms");
  });

  it("strips trailing slashes", () => {
    expect(stripTrailingSlashes("http://es:9200///")).toBe("http://es:9200");
    expect(stripTrailingSlashes("http://es:9200")).toBe("http://es:9200");
    expect(stripTrailingSlashes("/")).toBe("");
  });
});
