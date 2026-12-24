import { defineConfig } from "vitest/config";

export default defineConfig({
    oxc: { jsx: { runtime: "automatic" } },
    test: {
        globals: true,
        environment: "jsdom",
        setupFiles: ["./src/test-setup.ts"],
        include: ["src/__tests__/**/*.test.ts", "src/__tests__/**/*.test.tsx"],
    },
});
