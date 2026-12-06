import { defineConfig } from "vitest/config";

// Vitest 4 ignores vitest.workspace.ts; projects are declared here.
// Each workspace dir is a project: it uses its own vitest.config.ts when present,
// otherwise vitest defaults (picks up *.test.ts / *.spec.ts files).
export default defineConfig({
    test: {
        projects: ["packages/*", "apps/*"],
    },
});
