// eslint-plugin-jsx-a11y's peer range stops at ESLint 9 but it works on 10;
// see pnpm-workspace.yaml.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y";
import globals from "globals";
import boundaries from "eslint-plugin-boundaries";

// The layer and feature rules, written as data. Everything below is derived
// from these two tables; edit them, not the policy code.

// Lowest layer first. A layer may import itself and every layer before it.
const LAYERS = ["core", "platform", "shared", "feature", "app"];

// Feature -> the features it may import (through their index.ts). Anything not
// listed is forbidden, which also rules out cycles between features.
const FEATURE_IMPORTS = {
  connections: [],
  history: ["connections"],
  variables: ["connections"],
  editor: ["connections"],
  run: ["editor", "connections", "variables", "settings", "history"],
  response: ["run", "tabs"],
  saved: [],
  settings: [],
  tabs: ["run"],
  updates: [],
};

// A feature's public surface is its index.ts; the rest is private to it.
const FEATURE_ENTRY = "index.{ts,tsx}";
const owner = "{{ from.element.captured.name }}";

const boundaryPolicies = [
  // Layers: each one may import itself and the layers below it. Features are
  // left out here; the policies below say which feature may import which.
  ...LAYERS.map((layer, i) => ({
    from: { element: { type: layer } },
    allow: { to: { element: { types: LAYERS.slice(0, i + 1).filter((l) => l !== "feature") } } },
  })),
  // Inside a feature: relative imports to its own files, never its own index.ts.
  {
    from: { element: { type: "feature" } },
    allow: { to: { element: { type: "feature", captured: { name: owner } } } },
    disallow: {
      to: { element: { type: "feature", captured: { name: owner }, fileInternalPath: FEATURE_ENTRY } },
    },
    message: "Import your own feature's files with a relative path, not through its index.ts.",
  },
  // Between features: only the directions in FEATURE_IMPORTS, only via index.ts.
  ...Object.entries(FEATURE_IMPORTS)
    .filter(([, targets]) => targets.length > 0)
    .map(([from, targets]) => ({
      from: { element: { type: "feature", captured: { name: from } } },
      allow: {
        to: { element: { type: "feature", captured: { name: targets }, fileInternalPath: FEATURE_ENTRY } },
      },
    })),
  // The app shell wires features together, through their index.ts only.
  {
    from: { element: { type: "app" } },
    allow: { to: { element: { type: "feature", fileInternalPath: FEATURE_ENTRY } } },
  },
];

export default tseslint.config(
  { ignores: ["dist/**", "src-tauri/**", "src/platform/bindings/**", "node_modules/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  { files: ["**/*.js", "**/*.mjs"], ...tseslint.configs.disableTypeChecked },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks, "jsx-a11y": jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
    },
  },
  {
    files: [
      "src/**/*.test.{ts,tsx}",
      "src/test/**",
      "src/features/editor/testing.ts",
      "scripts/**/*.{mjs,ts}",
      "vite.config.ts",
      "eslint.config.js",
    ],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // Layer and feature import rules; tests follow the folder they sit in.
    // src/main.tsx and src/test/** match no element, so they may import anything.
    files: ["src/**/*.{ts,tsx}"],
    plugins: { boundaries },
    settings: {
      "boundaries/include": ["src/**/*.{ts,tsx}"],
      // Resolves the "@/" alias through tsconfig.app.json paths.
      "import/resolver": { typescript: { project: "tsconfig.app.json" } },
      "boundaries/elements": [
        ...LAYERS.filter((l) => l !== "feature").map((type) => ({
          type,
          pattern: `src/${type}`,
          partialMatch: false,
        })),
        { type: "feature", pattern: "src/features/*", capture: ["name"], partialMatch: false },
      ],
    },
    rules: {
      "boundaries/dependencies": ["error", { default: "disallow", checkInternals: true, policies: boundaryPolicies }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/**/*.test.{ts,tsx}", "src/test/**", "src/features/editor/testing.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/test/*", "**/test/*", "**/testing", "./testing"],
              message: "Test helpers (src/test/, a feature's testing.ts) are for tests only.",
            },
          ],
        },
      ],
    },
  },
  {
    // Tests poke at mocks and untyped fixtures; type-unsafe access is fine there.
    files: ["**/*.test.{ts,tsx}", "src/test/**"],
    rules: {
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/unbound-method": "off",
      // Async mock stubs and explicit casts on testing-library queries are fine in tests.
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/no-unnecessary-type-assertion": "off",
    },
  },
  {
    // The fake editor handle is attached during render on purpose.
    files: ["src/test/withEditor.tsx"],
    rules: { "react-hooks/refs": "off" },
  },
);
