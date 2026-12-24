import { defineConfig } from "vitest/config";

export default defineConfig({
    // Use the automatic JSX runtime in test — source files rely on Next's
    // transform in production and do not explicitly `import React`.
    oxc: {
        jsx: { runtime: "automatic" },
    },
    test: {
        globals: true,
        environment: "jsdom",
        include: [
            "src/__tests__/**/*.test.ts",
            "src/__tests__/**/*.test.tsx",
        ],
        coverage: {
            provider: "v8",
            reportsDirectory: "coverage",
        },
    },
});
