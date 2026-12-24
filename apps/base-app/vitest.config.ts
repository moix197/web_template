import { configDefaults, defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    oxc: { jsx: { runtime: "automatic" } },
    test: {
        globals: true,
        globalSetup: ["../../packages/test-utils/src/db/globalSetup.ts"],
        setupFiles: ["./vitest.product.setup.ts"],
        environment: "node",
        include: [
            "src/__tests__/**/*.test.ts",
            "src/__tests__/**/*.test.tsx",
        ],
        // Real-Mongo tests run via `npm run test:integration` (vitest.integration.config.ts)
        exclude: [...configDefaults.exclude, "src/__tests__/integration/**"],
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
                find: "@moix197/next-server/user-facing-error",
                replacement: path.resolve(__dirname, "../../packages/next-server/src/api/handlers/UserFacingError.ts"),
            },
            {
                find: "@moix197/rate-limit/server",
                replacement: path.resolve(__dirname, "../../packages/rate-limit/src/server.ts"),
            },
            {
                find: "@moix197/email-integrations/config",
                replacement: path.resolve(__dirname, "../../packages/email-integrations/src/config.ts"),
            },
            {
                find: "@moix197/i18n/supportedLocales",
                replacement: path.resolve(__dirname, "../../packages/i18n/src/supportedLocales.ts"),
            },
            {
                find: "@moix197/email-integrations/config",
                replacement: path.resolve(__dirname, "../../packages/email-integrations/src/config.ts"),
            },
            // @moix197/auth lives in packages/web_auth (dir name != package name).
            {
                find: /^@moix197\/auth(?=\/|$)/,
                replacement: path.resolve(__dirname, "../../packages/web_auth"),
            },
            // @moix197/dashboard lives in packages/base-dashboard.
            {
                find: /^@moix197\/dashboard(?=\/|$)/,
                replacement: path.resolve(__dirname, "../../packages/base-dashboard"),
            },
            // @moix197/file_explorer lives in packages/filex_explorer.
            {
                find: /^@moix197\/file_explorer(?=\/|$)/,
                replacement: path.resolve(__dirname, "../../packages/filex_explorer"),
            },
            // @moix197/text-editor lives in packages/text_editor.
            {
                find: /^@moix197\/text-editor(?=\/|$)/,
                replacement: path.resolve(__dirname, "../../packages/text_editor"),
            },
            { find: "@/", replacement: path.resolve(__dirname, "./src") + "/" },
            {
                find: /^@moix197\//,
                replacement: path.resolve(__dirname, "../../packages") + "/",
            },
        ],
    },
});
