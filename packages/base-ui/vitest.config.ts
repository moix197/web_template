import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
    oxc: {
        jsx: { runtime: "automatic" },
    },
    resolve: {
        alias: {
            // @moix197/validation's package.json points "main" to "index.ts" which
            // does not exist — the built entry is "index.js". This alias makes Vite
            // resolve the correct file when building the test module graph.
            "@moix197/validation": path.resolve(
                __dirname,
                "../../packages/validation/index.js",
            ),
        },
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
