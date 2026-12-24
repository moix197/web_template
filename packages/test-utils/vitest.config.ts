import { defineConfig } from "vitest/config";

export default defineConfig({
    oxc: { jsx: { runtime: "automatic" } },
    test: {
        globals: true,
        globalSetup: ["./src/db/globalSetup.ts"],
        include: ["src/__tests__/**/*.test.ts"],
        // mongodb-memory-server boots a real Mongo process; the default 5s
        // hook timeout can flake on cold starts (first-run binary download
        // and Windows Defender scan).
        hookTimeout: 60_000,
        testTimeout: 30_000,
        coverage: {
            provider: "v8",
            reportsDirectory: "coverage",
        },
    },
});
