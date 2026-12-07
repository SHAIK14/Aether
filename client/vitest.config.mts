import { defineConfig } from "vitest/config";

// Chart engine tests: pure logic only (maths, indicators, scripts, alerts, intervals).
export default defineConfig({
  // No PostCSS/Tailwind for logic tests (the app's postcss config is for Next.js).
  css: { postcss: { plugins: [] } },
  test: { include: ["chart-engine/**/*.test.ts", "lib/**/*.test.ts"], environment: "node" },
});
