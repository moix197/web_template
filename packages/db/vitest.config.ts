import { defineConfig } from "vitest/config";

export default defineConfig({
    oxc: { jsx: { runtime: "automatic" } },
    test: {
        globals: true,
        include: ["src/__tests__/**/*.test.ts", "utils/__tests__/**/*.test.ts"],
        exclude: ["src/__tests__/integration/**"],
        coverage: {
            provider: "v8",
            reportsDirectory: "coverage",
        },
    },
});
