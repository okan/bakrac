import path from "node:path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { esDevProxy } from "./scripts/es-dev-proxy.ts";

export default defineConfig(() => ({
  plugins: [react(), esDevProxy()],

  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },

  test: {
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"],
    setupFiles: ["src/test/setup.ts"],
    // Vitest empties every stylesheet a test imports; the contrast test reads them as text.
    css: { include: /\.css\?raw$/ },
  },

  // Keeps Rust compiler output visible when Vite starts under `tauri dev`.
  clearScreen: false,
  server: {
    // Tauri loads the UI from this port (devUrl in tauri.conf.json), so fail if it is taken.
    port: 1420,
    strictPort: true,
    watch: {
      // The Rust build writes into src-tauri all the time.
      ignored: ["**/src-tauri/**"],
    },
  },
}));
