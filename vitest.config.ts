import { defineConfig } from "vitest/config";

// Vitest 4 removed `defineWorkspace` / `vitest.workspace.ts`. Multi-project
// runs are now expressed via `test.projects` on the root config. Each entry
// resolves the package's own `vitest.config.ts`, so per-package settings
// (jsdom for base-dashboard, the `@/` alias for apps/base-app, the integration
// test excludes for payments, etc.) are honored exactly as when the
// per-package `npm test` is run inside that package.
//
// Integration configs (`vitest.integration.config.ts`) are intentionally
// omitted — they require mongodb-memory-server and are run via
// `npm run test:integration` inside the package.
export default defineConfig({
    test: {
        // `npm run test:coverage`. Report only, no thresholds yet.
        coverage: {
            provider: "v8",
            reportOnFailure: true,
            reporter: ["text-summary", "lcov"],
            include: ["apps/*/src/**", "packages/*/src/**", "packages/*/utils/**"],
            exclude: [
                "**/__tests__/**",
                "**/*.test.*",
                "**/*.d.ts",
                "**/node_modules/**",
            ],
        },
        // Packages without their own `vitest.config.ts` (ai, ai-email, base-ui,
        // next-ui, mcp-server) still get picked up via the directory entry —
        // Vitest falls back to a default project config there, which is fine
        // for the plain DI-mock unit tests they contain.
        projects: [
            "apps/base-app",
            "apps/mcp-server",
            "scripts",
            "packages/ai",
            "packages/ai-email",
            "packages/base-dashboard",
            "packages/base-ui",
            "packages/book",
            "packages/db",
            "packages/email-integrations",
            "packages/filex_explorer",
            "packages/forms",
            "packages/helpers",
            "packages/i18n",
            "packages/mailer",
            "packages/next-server",
            "packages/next-ui",
            "packages/notifications",
            "packages/observability",
            "packages/payments",
            "packages/pdf_handler",
            "packages/queue",
            "packages/text_editor",
            "packages/rate-limit",
            "packages/realtime-server",
            "packages/server-helpers",
            "packages/test-utils",
            "packages/validation",
            "packages/web_auth",
        ],
    },
});
