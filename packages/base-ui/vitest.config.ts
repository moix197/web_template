import { defineConfig } from "vitest/config";

export default defineConfig({
    esbuild: {
        jsx: "automatic",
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
