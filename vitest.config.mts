import { defineConfig } from "vitest/config";
import path from "node:path";

/** Unit tests for pure logic (money, signatures, schemas). Browser journeys are Playwright (tests/*.spec.ts). */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname),
      // server-only guards the bundle; in unit tests the modules simply run on Node
      "server-only": path.resolve(import.meta.dirname, "tests/unit/server-only-stub.ts"),
    },
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
