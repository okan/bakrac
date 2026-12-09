import type { ThemeSetting } from "./types";

const media = window.matchMedia("(prefers-color-scheme: dark)");
let current: ThemeSetting = "system";

function resolve(setting: ThemeSetting): "light" | "dark" {
  if (setting === "system") return media.matches ? "dark" : "light";
  return setting;
}

export function applyTheme(setting: ThemeSetting) {
  current = setting;
  document.documentElement.dataset.theme = resolve(setting);
}

media.addEventListener("change", () => {
  if (current === "system") applyTheme(current);
});
