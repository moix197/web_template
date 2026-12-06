import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
    resolve: {
        // Mirrors tsconfig `paths` ("@/*" -> "src/*") so route modules load in tests
        alias: [{ find: /^@\//, replacement: fileURLToPath(new URL("./src/", import.meta.url)) }],
    },
    test: {
        globals: true,
        environment: "node",
        include: ["src/__tests__/**/*.test.ts"],
    },
});
