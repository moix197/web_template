import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@moix197/helpers/src/roleHelpers", () => ({
    roleHasGlobalVisibilityForCategory: (role: string) => role === "owner",
}));
import { assertFileSystemRenameAccess } from "../lib/fileSystemRenameAccess";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const ITEM = "64b7f0c2a1b2c3d4e5f60719";
const MEMBER = "64b7f0c2a1b2c3d4e5f6071a";
const USER = "64b7f0c2a1b2c3d4e5f6071b";
const FILE = "64b7f0c2a1b2c3d4e5f6071c";
const OTHER_MEMBER = "64b7f0c2a1b2c3d4e5f6071d";

function makeUserTenant(overrides: Partial<AuthenticatedUserTenant> = {}): AuthenticatedUserTenant {
    return { _id: MEMBER, userId: USER, role: "member", tenantId: { _id: TENANT, industry: "default" }, ...overrides };
}

function makeFile(overrides: Record<string, unknown> = {}) {
    return { _id: FILE, tenantId: TENANT, path: `${TENANT}/books/${ITEM}/doc.pdf`, uploadedBy: MEMBER, ...overrides };
}

function makeDeps(file: Record<string, unknown> | null = makeFile()) {
    return {
        getConfigs: vi.fn().mockReturnValue({ books: { data: { model: "books" } } }),
        getDataFromDb: vi.fn(async ({ category }: { category: string }) =>
            category === "fileSystem" ? (file ? [file] : []) : [{ _id: ITEM, tenantId: TENANT }],
        ),
        checkUpdatePermission: vi.fn().mockResolvedValue(true),
        hasGlobalVisibility: vi.fn().mockReturnValue(false),
        models: {},
    };
}

const run = (
    deps: ReturnType<typeof makeDeps>,
    fileId: unknown = FILE,
    userTenant = makeUserTenant(),
    userToken: { id: string; role: string } = { id: USER, role: "user" },
) => assertFileSystemRenameAccess({ fileId, userTenant, userToken }, deps);

describe("assertFileSystemRenameAccess", () => {
    let deps: ReturnType<typeof makeDeps>;
    beforeEach(() => {
        deps = makeDeps();
    });

    it("allows the uploader with update access on the item folder", async () => {
        await expect(run(deps)).resolves.toBeUndefined();
        expect(deps.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "fileSystem", modelKey: "fileSystems", data: { _id: FILE, tenantId: TENANT } }),
        );
        expect(deps.checkUpdatePermission).toHaveBeenCalledWith(
            expect.objectContaining({ category: "books", itemId: ITEM, tenantId: TENANT, userId: MEMBER }),
        );
    });

    it("allows a global-visibility (admin) role that did not upload the file", async () => {
        deps = makeDeps(makeFile({ uploadedBy: OTHER_MEMBER }));
        deps.hasGlobalVisibility.mockReturnValue(true);
        await expect(run(deps)).resolves.toBeUndefined();
        expect(deps.hasGlobalVisibility).toHaveBeenCalledWith("member", "default", "fileSystem", "user");
    });

    it("allows a system owner (session role) who did not upload the file and is a plain tenant member", async () => {
        deps = makeDeps(makeFile({ uploadedBy: OTHER_MEMBER }));
        deps.hasGlobalVisibility.mockImplementation(
            (_role: string, _industry: string, _category: string, systemRole?: string | null) => systemRole === "owner",
        );

        await expect(run(deps, FILE, makeUserTenant(), { id: USER, role: "owner" })).resolves.toBeUndefined();

        expect(deps.hasGlobalVisibility).toHaveBeenCalledWith("member", "default", "fileSystem", "owner");
        expect(deps.checkUpdatePermission).toHaveBeenCalled();
    });

    it("denies a non-uploader without global visibility", async () => {
        deps = makeDeps(makeFile({ uploadedBy: OTHER_MEMBER }));
        await expect(run(deps)).rejects.toThrow(/uploader or an admin/);
        expect(deps.checkUpdatePermission).not.toHaveBeenCalled();
    });

    it("denies a folder without an uploader to a non-admin", async () => {
        deps = makeDeps(makeFile({ uploadedBy: undefined }));
        await expect(run(deps)).rejects.toThrow(/uploader or an admin/);
    });

    it("denies when the caller lacks update access on the item folder's item", async () => {
        deps.checkUpdatePermission.mockResolvedValue(false);
        await expect(run(deps)).rejects.toThrow("You don't have access to this item");
    });

    it("denies when the item folder's item is not in the caller's tenant", async () => {
        deps.getDataFromDb.mockImplementation(async ({ category }: { category: string }) =>
            category === "fileSystem" ? [makeFile()] : [],
        );
        await expect(run(deps)).rejects.toThrow("Parent item not found");
    });

    it("denies an entry whose folder category is not a config key", async () => {
        deps = makeDeps(makeFile({ path: `${TENANT}/nope/${ITEM}/doc.pdf` }));
        await expect(run(deps)).rejects.toThrow("Invalid parent category");
    });

    it.each([`${TENANT}/books`, `${TENANT}/books/${ITEM}`])("denies renaming the root folder %s", async (path) => {
        deps = makeDeps(makeFile({ path }));
        deps.hasGlobalVisibility.mockReturnValue(true);
        await expect(run(deps)).rejects.toThrow(/can't be renamed/);
        expect(deps.checkUpdatePermission).not.toHaveBeenCalled();
    });

    it("denies a file of another tenant (not found in the caller's tenant)", async () => {
        deps = makeDeps(null);
        await expect(run(deps)).rejects.toThrow("File not found");
    });

    it("rejects a non-ObjectId id without DB work", async () => {
        await expect(run(deps, { $ne: null })).rejects.toThrow();
        expect(deps.getDataFromDb).not.toHaveBeenCalled();
    });
});
