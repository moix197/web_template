import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { resolveTenantLocaleById, type ResolveTenantLocaleByIdDeps } from "../resolveTenantLocaleById";

type TestModels = { tenants: Record<string, unknown> };
type GetDataFromDb = ResolveTenantLocaleByIdDeps<TestModels>["getDataFromDb"];

// --- Fixture factory ---
function makeTenantDoc(overrides: Record<string, unknown> = {}) {
    return {
        _id: "tenant_abc",
        tenantId: "tenant_abc",
        name: "Acme Weddings",
        ...overrides,
    };
}

function makeDeps(getDataFromDb: Mock<GetDataFromDb>): ResolveTenantLocaleByIdDeps<TestModels> {
    return {
        getDataFromDb,
        models: { tenants: {} },
    };
}

describe("resolveTenantLocaleById", () => {
    let getDataFromDb: Mock<GetDataFromDb>;

    beforeEach(() => {
        getDataFromDb = vi.fn<GetDataFromDb>();
    });

    it('returns "es" when tenant doc has language "es"', async () => {
        getDataFromDb.mockResolvedValue([makeTenantDoc({ language: "es" })]);

        const result = await resolveTenantLocaleById("tenant_abc", makeDeps(getDataFromDb));

        expect(result).toBe("es");
    });

    it('returns "en" when tenant doc has language "en"', async () => {
        getDataFromDb.mockResolvedValue([makeTenantDoc({ language: "en" })]);

        const result = await resolveTenantLocaleById("tenant_abc", makeDeps(getDataFromDb));

        expect(result).toBe("en");
    });

    it('returns "en" when tenant doc has no language field', async () => {
        getDataFromDb.mockResolvedValue([makeTenantDoc()]);

        const result = await resolveTenantLocaleById("tenant_abc", makeDeps(getDataFromDb));

        expect(result).toBe("en");
    });

    it('returns "en" when getDataFromDb returns empty array (tenant not found)', async () => {
        getDataFromDb.mockResolvedValue([]);

        const result = await resolveTenantLocaleById("tenant_abc", makeDeps(getDataFromDb));

        expect(result).toBe("en");
    });

    it('returns "en" when getDataFromDb returns null', async () => {
        getDataFromDb.mockResolvedValue(null);

        const result = await resolveTenantLocaleById("tenant_abc", makeDeps(getDataFromDb));

        expect(result).toBe("en");
    });

    it("calls getDataFromDb with category tenants and _id filter", async () => {
        getDataFromDb.mockResolvedValue([makeTenantDoc({ language: "es" })]);
        const models: TestModels = { tenants: {} };

        await resolveTenantLocaleById("tenant_abc", { getDataFromDb, models });

        expect(getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "tenants",
                data: { _id: "tenant_abc" },
                models,
            }),
        );
    });

    it("calls getDataFromDb exactly once per invocation", async () => {
        getDataFromDb.mockResolvedValue([makeTenantDoc({ language: "es" })]);

        await resolveTenantLocaleById("tenant_abc", makeDeps(getDataFromDb));

        expect(getDataFromDb).toHaveBeenCalledTimes(1);
    });

    // --- never-throws contract ---

    it('returns "en" (never throws) when getDataFromDb rejects with a DB error', async () => {
        getDataFromDb.mockRejectedValue(new Error("db down"));

        const result = await resolveTenantLocaleById("tenant_abc", makeDeps(getDataFromDb));

        expect(result).toBe("en");
        expect(getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: { _id: "tenant_abc" } }),
        );
    });
});
