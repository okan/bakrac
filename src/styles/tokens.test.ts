import { describe, expect, it } from "vitest";
import tokensCss from "./tokens.css?raw";
import sharedCss from "@/shared/shared.css?raw";
import runCss from "@/features/run/run.css?raw";

/** The declarations of the first rule whose selector is exactly `selector`. */
function declarations(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = start < 0 ? "" : css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries(
    body
      .split(";")
      .map((line) => line.split(":").map((part) => part.trim()))
      .filter((parts) => parts.length === 2),
  );
}

const light = declarations(tokensCss, ":root");
const themes = { light, dark: { ...light, ...declarations(tokensCss, ':root[data-theme="dark"]') } };

/** Relative luminance of a `#rrggbb` colour, as WCAG defines it. */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [dim, bright] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (bright + 0.05) / (dim + 0.05);
}

const token = (value: string | undefined) => /^var\((--[\w-]+)\)$/.exec(value ?? "")?.[1];

describe.each([
  [".btn-danger-solid", sharedCss],
  [".btn-prod", runCss],
])("%s", (selector, css) => {
  const rule = declarations(css, selector);

  it.each(["light", "dark"] as const)("has a label that is readable on its fill in the %s theme", (theme) => {
    const label = themes[theme][token(rule.color) ?? ""];
    const fill = themes[theme][token(rule.background) ?? ""];
    expect([label, fill]).toEqual([expect.stringMatching(/^#[0-9a-f]{6}$/), expect.stringMatching(/^#[0-9a-f]{6}$/)]);
    // WCAG AA for text of this size.
    expect(contrast(label, fill)).toBeGreaterThanOrEqual(4.5);
  });
});
