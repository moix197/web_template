import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";

// Regression: /api/pdf/extract-and-update loaded and updated the item with a
// tenant-only filter, so a member could run an extraction (and write the
// extracted fields) on an item getData hides from them. The lookup and the
// write now use buildReadableItemFilter (tenant + data scope + visibility).

const TENANT = "64b000000000000000000001";
const ME = "64b0000000000000000000aa";
const ITEM = "64b0000000000000000000a1";
const HIDDEN = { _id: { $in: [] } };

const m = vi.hoisted(() => ({
    ctx: undefined as Record<string, unknown> | undefined,
    getDataFromDb: vi.fn<(args: { data: Record<string, unknown> }) => Promise<unknown[]>>(async () => []),
    updateItemFromDb: vi.fn(async () => ({})),
    buildReadVisibilityFilter: vi.fn(async (): Promise<Record<string, unknown> | null> => null),
    checkUpdatePermission: vi.fn(async () => true),
    loadReferencedPdf: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: Record<string, () => unknown>) => handlers.POST,
}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@moix197/next-server", () => ({
    getRequestContext: () => m.ctx,
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string; statusCode?: number }) {
            super(params.key);
        }
    },
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/data/config/configs", () => ({
    getConfigByCategory: () => ({
        projects: {
            data: { model: "projects", scope: "all" },
            visibility: { rules: { private: { allowCreator: true } } },
            pdfExtraction: { fieldName: "contract", patterns: [] },
        },
    }),
}));
vi.mock("@moix197/db/server", () => ({
    getDataFromDb: m.getDataFromDb,
    updateItemFromDb: m.updateItemFromDb,
    addItemToDb: vi.fn(),
    checkIfItemExistsOnDb: vi.fn(),
    buildReadVisibilityFilter: m.buildReadVisibilityFilter,
    isTenantScopedModel: () => true,
}));
vi.mock("@moix197/web_auth/src/server/membershipCheck", () => ({
    checkUpdatePermission: m.checkUpdatePermission,
}));
vi.mock("@moix197/helpers/src/roleHelpers", () => ({
    roleHasGlobalVisibilityForCategory: (role: string) => role === "owner",
}));
vi.mock("@moix197/pdf_handler", () => ({
    extractTextFromPdf: vi.fn(async () => "text"),
    applyExtractionPatterns: vi.fn(() => ({ mainItem: { total: 1 }, extractedValues: [], errors: [] })),
    isValidPdfBuffer: vi.fn(() => true),
}));
vi.mock("@moix197/file_explorer", () => ({ getMaxUploadBytes: () => 1, readStoredFile: vi.fn() }));
vi.mock("@/lib/loadReferencedPdf", () => ({ loadReferencedPdf: m.loadReferencedPdf }));
vi.mock("@moix197/helpers/server", () => ({ runConfigActions: vi.fn() }));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));

import { POST } from "../app/api/pdf/extract-and-update/route";

const run = () => (POST as unknown as () => Promise<unknown>)();

function makeUserTenant(role: string): AuthenticatedUserTenant {
    return {
        _id: ME,
        userId: "64b0000000000000000000ff",
        role,
        tenantId: { _id: TENANT, industry: "weddings", status: "active" },
    };
}

function setRequest(role: string) {
    m.ctx = {
        body: { itemId: ITEM, category: "projects", activeTenant: { _id: TENANT } },
        userToken: { id: "u1", role: null },
        userTenant: makeUserTenant(role),
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    // Fake DB: the hidden-visibility clause matches nothing.
    m.getDataFromDb.mockImplementation(async ({ data }) => {
        const clauses = (data.$and ?? []) as unknown[];
        return clauses.some((c) => JSON.stringify(c) === JSON.stringify(HIDDEN)) ? [] : [{ _id: ITEM, tenantId: TENANT }];
    });
    m.loadReferencedPdf.mockResolvedValue({ ok: true, buffer: Buffer.from("%PDF") });
});

describe("/api/pdf/extract-and-update read visibility", () => {
    it("404s for an item the caller can't read, without extracting or writing", async () => {
        m.buildReadVisibilityFilter.mockResolvedValue(HIDDEN);
        setRequest("projectDirector");

        await expect(run()).rejects.toThrow("errors.itemNotFound");
        expect(m.checkUpdatePermission).not.toHaveBeenCalled();
        expect(m.loadReferencedPdf).not.toHaveBeenCalled();
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
    });

    it("writes a readable item with the visibility clause and its model key", async () => {
        const readable = { _id: { $in: [ITEM] } };
        m.buildReadVisibilityFilter.mockResolvedValue(readable);
        setRequest("projectDirector");

        await run();

        expect(m.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                modelKey: "projects",
                filterValues: { _id: ITEM, tenantId: TENANT, $and: [readable] },
            }),
        );
    });

    it("leaves owners unconstrained (no visibility query)", async () => {
        setRequest("owner");

        await run();

        expect(m.buildReadVisibilityFilter).not.toHaveBeenCalled();
        expect(m.updateItemFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ filterValues: { _id: ITEM, tenantId: TENANT } }),
        );
    });
});

describe("/api/pdf/extract-and-update on a paused (read-only) tenant", () => {
    it("rejects with the frozen error before reading or writing", async () => {
        setRequest("owner");
        m.ctx!.userTenant = { ...makeUserTenant("owner"), tenantId: { _id: TENANT, industry: "weddings", status: "paused" } };

        await expect(run()).rejects.toThrow(/currently frozen/);
        expect(m.loadReferencedPdf).not.toHaveBeenCalled();
        expect(m.updateItemFromDb).not.toHaveBeenCalled();
    });
});
