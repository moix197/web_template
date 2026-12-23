import { defineConfig } from "vitest/config";

export default defineConfig({
    oxc: { jsx: { runtime: "automatic" } },
    test: {
        globals: true,
        globalSetup: ["../test-utils/src/db/globalSetup.ts"],
        include: ["src/__tests__/integration/**/*.test.ts"],
        // First run downloads the mongodb-memory-server binary.
        // Windows Defender scans it, so allow up to 60s for hooks.
        hookTimeout: 60_000,
        coverage: {
            provider: "v8",
            reportsDirectory: "coverage-integration",
        },
    },
});
