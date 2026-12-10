/**
 * Industry registry (plans/in-progress/industry-registry.md, Phase 1): `configs.ts`
 * runs the category-key rules at module load. Kept in its own file because
 * vi.resetModules() / vi.doMock would hand other tests fresh config objects and
 * break their identity checks.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

// Each test re-imports the whole configs/React-icons graph after resetModules; slow under full-suite load.
const IMPORT_TIMEOUT_MS = 30_000;

describe("configs.ts module load", () => {
    // configs.ts imports "../../industries/registry"; vitest mocks by resolved file, so this id matches it.
    const REGISTRY_MODULE = "@/industries/registry";
    const CONFIGS_MODULE = "@/data/config/configs";

    afterEach(() => {
        vi.doUnmock(REGISTRY_MODULE);
        vi.resetModules();
    });

    it("loads with the real registry", async () => {
        vi.resetModules();
        await expect(import(CONFIGS_MODULE)).resolves.toHaveProperty("getConfigByCategory");
    }, IMPORT_TIMEOUT_MS);

    it("fails when a registry entry's category key collides with a common key", async () => {
        vi.resetModules();
        vi.doMock(REGISTRY_MODULE, async () => {
            const core = await vi.importActual<typeof import("@/industries/_core/defineIndustry")>(
                "@/industries/_core/defineIndustry",
            );
            const { default: booksConfig } =
                await vi.importActual<typeof import("@/data/config/books")>("@/data/config/books");
            const demo = core.defineIndustry({
                key: "demo",
                label: { en: "Demo", es: "Demo" },
                visibility: "public",
                roles: "standard",
                categories: { contacts: { ...booksConfig } },
            });
            return {
                industryRegistry: core.buildIndustryRegistry([demo]),
                LEGACY_INDUSTRY_KEYS: core.LEGACY_INDUSTRY_KEYS,
            };
        });
        await expect(import(CONFIGS_MODULE)).rejects.toThrow(
            /Category key "contacts" of industry "demo" collides with common category "contacts"/,
        );
    }, IMPORT_TIMEOUT_MS);
});
