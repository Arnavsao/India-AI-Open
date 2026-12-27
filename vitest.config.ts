import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Same "@/" -> "src/" alias that tsconfig.json uses, so tests import like the app does.
const alias = { "@": path.resolve(path.dirname(fileURLToPath(import.meta.url)), "src") };

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: { name: "unit", include: ["tests/unit/**/*.test.ts"] },
      },
      {
        resolve: { alias },
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          setupFiles: ["tests/integration/env.ts", "tests/integration/setup.ts"],
          // Tests share one database, so files must run one at a time.
          fileParallelism: false,
        },
      },
      {
        resolve: { alias },
        test: {
          name: "traps",
          include: ["tests/traps/**/*.test.ts"],
          fileParallelism: false,
          testTimeout: 30000,
          // Vite sets BASE_URL to its own base path ("/") in every test worker, which would hide the
          // server address given on the command line; this hands that address through instead.
          env: { BASE_URL: process.env.BASE_URL ?? "" },
        },
      },
    ],
  },
});
