// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { RequestPreview } from "./RequestPreview";

describe("RequestPreview", () => {
  it("shows the whole text with editor token colors", () => {
    const text = 'GET /orders/_search\n# newest first\n{\n  "size": 2\n}';
    const { container } = render(<RequestPreview text={text} className="extra" />);
    const pre = container.querySelector("pre")!;
    expect(pre.className).toBe("request-preview extra");
    expect(pre.textContent).toBe(text);
    const colored = (s: string) => [...pre.querySelectorAll("span")].find((el) => el.textContent === s)?.className;
    // Method, key and number get different highlight classes.
    const classes = [colored("GET"), colored('"size"'), colored("2")];
    expect(classes.every(Boolean)).toBe(true);
    expect(new Set(classes).size).toBe(3);
  });

  it("shortens very long texts at a line break and says how much is left out", () => {
    const line = `{ "index": {} }\n{ "field": "${"x".repeat(80)}" }\n`;
    const text = `POST /_bulk\n${line.repeat(400)}`;
    const { container } = render(<RequestPreview text={text} />);
    const pre = container.querySelector("pre")!;
    const note = pre.querySelector(".request-preview-more")!;
    expect(note.textContent).toMatch(/^\n… [\d.]+ KB more not shown$/);
    const shown = pre.textContent.slice(0, -note.textContent.length);
    expect(shown.length).toBeLessThanOrEqual(20_000);
    expect(text.startsWith(shown)).toBe(true);
    expect(text[shown.length]).toBe("\n");
  });
});
