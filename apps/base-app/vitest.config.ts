import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    test: {
        globals: true,
        environment: "node",
        include: [
            "src/__tests__/**/*.test.ts",
            "src/__tests__/**/*.test.tsx",
        ],
        coverage: {
            provider: "v8",
            reportsDirectory: "coverage",
        },
    },
    resolve: {
        alias: [
            // Specific subpath overrides must be listed BEFORE the blanket
            // @moix197/ alias, because Vite uses the first matching entry.
            // Packages that place their subpath barrel under src/ (not the
            // package root) need an explicit entry here.
            {
                find: "@moix197/rate-limit/server",
                replacement: path.resolve(__dirname, "../../packages/rate-limit/src/server.ts"),
            },
            { find: "@/", replacement: path.resolve(__dirname, "./src") + "/" },
            {
                find: /^@moix197\//,
                replacement: path.resolve(__dirname, "../../packages") + "/",
            },
        ],
    },
});
