import { defineConfig } from "vitest/config";

export default defineConfig({
    oxc: { jsx: { runtime: "automatic" } },
    test: {
        include: ["src/__tests__/**/*.test.ts", "src/__tests__/**/*.test.tsx"],
    },
});
