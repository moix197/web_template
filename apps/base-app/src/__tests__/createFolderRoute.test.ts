import { describe, it, expect, vi, beforeEach } from "vitest";

// Security regression: the item check read `parentFolderId`, the folder was
// created under `parentId`. Sending only `parentId` skipped the check.

const TENANT = "64b000000000000000000001";
const PROJECT = "64b0000000000000000000c1";
const FOLDER = "64b0000000000000000000f1";
const MEMBER = "64b0000000000000000000bb";

const m = vi.hoisted(() => ({
    ctx: {} as Record<string, unknown>,
    createFolder: vi.fn(async () => undefined),
    checkUpdatePermission: vi.fn(),
    getDataFromDb: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({ customApiHandler: (handlers: { POST: unknown }) => handlers.POST }));
vi.mock("@/data/models/models", () => ({
    basicModels: { memberships: { find: () => ({ distinct: async () => [] }) } },
}));
vi.mock("@moix197/file_explorer", () => ({ createFolder: m.createFolder }));
vi.mock("@moix197/web_auth/src/server/membershipCheck", () => ({ checkUpdatePermission: m.checkUpdatePermission }));
vi.mock("@moix197/db/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/db/server")>()),
    getDataFromDb: m.getDataFromDb,
}));
vi.mock("@moix197/next-server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/next-server")>()),
    getRequestContext: () => m.ctx,
}));

import { POST } from "../app/api/fileSystem/createFolder/route";
import { setAuthConfig } from "@moix197/auth/config";
import { industryRoleRegistry } from "@/data/roles/registry";

/** Creates a folder as a project lead, inside the stored folder at `folderPath` (none = not found). */
function create(body: Record<string, unknown>, folderPath?: string) {
    m.ctx = {
        body: { tenantId: TENANT, name: "contract.pdf", parentCategory: "projects", ...body },
        userToken: { id: "64b0000000000000000000aa", role: "user" },
        userTenant: { _id: MEMBER, role: "projectLead", tenantId: { _id: TENANT, industry: "weddings", status: "active" } },
    };
    m.getDataFromDb.mockImplementation(async ({ category }: { category: string }) => {
        if (category !== "fileSystem") return [{ _id: PROJECT, tenantId: TENANT }];
        return folderPath ? [{ _id: FOLDER, tenantId: TENANT, isDirectory: true, path: folderPath }] : [];
    });
    return (POST as unknown as () => Promise<unknown>)();
}

beforeEach(() => {
    vi.clearAllMocks();
    setAuthConfig({ checkIfItemExistsOnDb: null, basicModels: {}, basicConfigs: {}, industryRoleRegistry, secret: "test" });
    m.checkUpdatePermission.mockResolvedValue(false);
});

describe("POST /api/fileSystem/createFolder inside an existing folder", () => {
    it.each([
        ["the item's folder", `${TENANT}/projects/${PROJECT}`],
        ["a folder below it", `${TENANT}/projects/${PROJECT}/contracts`],
    ])("refuses %s of an item the caller cannot update", async (_label, path) => {
        await expect(create({ parentId: FOLDER }, path)).rejects.toThrow("You don't have access to this item");

        expect(m.checkUpdatePermission).toHaveBeenCalledWith(
            expect.objectContaining({ category: "projects", itemId: PROJECT, tenantId: TENANT, userId: MEMBER }),
        );
        expect(m.createFolder).not.toHaveBeenCalled();
    });

    it("refuses a folder that is not in the caller's workspace", async () => {
        await expect(create({ parentId: FOLDER })).rejects.toThrow("Parent folder not found");
        expect(m.getDataFromDb).toHaveBeenCalledWith(expect.objectContaining({ data: { _id: FOLDER, tenantId: TENANT } }));
        expect(m.createFolder).not.toHaveBeenCalled();
    });

    it("allows it with update access to the item", async () => {
        m.checkUpdatePermission.mockResolvedValue(true);
        await create({ parentId: FOLDER }, `${TENANT}/projects/${PROJECT}`);
        expect(m.createFolder).toHaveBeenCalledWith(expect.objectContaining({ parentId: FOLDER, tenantId: TENANT }));
    });

    it("still allows a category folder that belongs to no item", async () => {
        await create({ parentId: FOLDER }, `${TENANT}/projects/templates`);
        expect(m.checkUpdatePermission).not.toHaveBeenCalled();
        expect(m.createFolder).toHaveBeenCalledTimes(1);
    });
});
