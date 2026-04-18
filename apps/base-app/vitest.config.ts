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
        alias: {
            "@/": path.resolve(__dirname, "./src") + "/",
            "@moix197/": path.resolve(__dirname, "../../packages") + "/",
        },
    },
});
