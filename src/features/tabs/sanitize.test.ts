import { describe, expect, it } from "vitest";
import { sanitizeActiveTabId, sanitizeTabs } from "./sanitize";

const tab = { id: "t1", title: "GET /", titleLocked: false, content: "GET /" };

describe("sanitizeTabs", () => {
  it("keeps well-formed tabs and drops the rest", () => {
    expect(sanitizeTabs([tab, { id: 1 }, { ...tab, id: "t1" }, { ...tab, id: "t2", content: "GET /a" }])).toEqual([
      tab,
      { ...tab, id: "t2", content: "GET /a" },
    ]);
  });

  it("treats an empty or damaged list as missing", () => {
    expect(sanitizeTabs([])).toBeUndefined();
    expect(sanitizeTabs("nope")).toBeUndefined();
    expect(sanitizeTabs([{ id: "x" }])).toBeUndefined();
  });
});

describe("sanitizeActiveTabId", () => {
  it("keeps a known id and otherwise uses the first tab", () => {
    const tabs = [tab, { ...tab, id: "t2" }];
    expect(sanitizeActiveTabId("t2", tabs)).toBe("t2");
    expect(sanitizeActiveTabId("missing", tabs)).toBe("t1");
    expect(sanitizeActiveTabId(1, tabs)).toBe("t1");
  });
});
