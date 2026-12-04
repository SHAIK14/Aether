import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({
  baseDirectory: import.meta.dirname,
});

// Import paths that leave client/chart-engine/ (it is at most two folders deep).
const OUTSIDE_ENGINE = [
  "@/*",
  "../app/*", "../components/*", "../lib/*",
  "../../app/*", "../../components/*", "../../lib/*",
  "../../../*",
];

const config = [
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "components/design-lab/archive/**",
      "next-env.d.ts",
    ],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      "react/no-unescaped-entities": "off",
    },
  },
  // Only the chart engine's render core may use the chart library (docs/CHART_ENGINE.md).
  {
    files: ["**/*.{ts,tsx}"],
    ignores: ["chart-engine/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["lightweight-charts"], message: "Charts go through the chart engine (client/chart-engine)." }] },
      ],
    },
  },
  // The chart engine is a standalone product: it may not reach into Aether,
  // and only its render core may touch the chart library (docs/CHART_ENGINE.md).
  {
    files: ["chart-engine/**/*.{ts,tsx}"],
    ignores: ["chart-engine/core/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: OUTSIDE_ENGINE, message: "The chart engine must not import from the Aether app." },
            { group: ["lightweight-charts"], message: "Only chart-engine/core/ may import the chart library." },
          ],
        },
      ],
    },
  },
  {
    files: ["chart-engine/core/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: OUTSIDE_ENGINE, message: "The chart engine must not import from the Aether app." }] },
      ],
    },
  },
];

export default config;
