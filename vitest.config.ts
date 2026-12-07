import path from "path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      $lib: path.resolve(__dirname, "src/lib"),
    },
  },
  test: {
    globals: true,
    environment: "node",
    fileParallelism: false,
    // Les tests e2e (e2e/*.spec.ts) sont exécutés par Playwright, pas par Vitest.
    include: ["tests/**/*.test.ts"],
  },
});
