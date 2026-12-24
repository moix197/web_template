import { defineConfig } from "vitest/config";
import baseConfig from "./vitest.config";

// Integration tests against mongodb-memory-server. Reuses the unit config's
// aliases; `include` / `exclude` are replaced, not merged (mergeConfig would
// concatenate them and keep the integration exclude).
export default defineConfig({
    oxc: { jsx: { runtime: "automatic" } },
    resolve: baseConfig.resolve,
    test: {
        globals: true,
        globalSetup: ["../../packages/test-utils/src/db/globalSetup.ts"],
        setupFiles: ["./vitest.product.setup.ts"],
        environment: "node",
        include: ["src/__tests__/integration/**/*.test.ts"],
        // First run downloads the mongodb-memory-server binary.
        // Windows Defender scans it, so allow up to 60s for hooks.
        hookTimeout: 60_000,
        testTimeout: 30_000,
        coverage: {
            provider: "v8",
            reportsDirectory: "coverage-integration",
        },
    },
});
