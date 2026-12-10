import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";
import type { LifecycleStatus } from "@moix197/helpers";

// A paused (read-only) tenant is rejected by every mutating file route with the
// same "frozen" error as /api/create, /api/update and /api/bulkCreate, before
// anything is written. An active tenant is unaffected.

const TENANT = "64b000000000000000000001";
const ME = "64b0000000000000000000aa";
const FILE = "64b0000000000000000000f1";
const FOLDER = "64b0000000000000000000f2";

const m = vi.hoisted(() => ({
    ctx: undefined as { body: Record<string, unknown>; userToken: { id: string }; userTenant: unknown } | undefined,
    userTenant: undefined as unknown,
    createFolder: vi.fn(async () => undefined),
    rename: vi.fn(async () => undefined),
    uploadFile: vi.fn(async () => ({ _id: "64b0000000000000000000f3", name: "a.txt" })),
    deleteItemFromDb: vi.fn(async () => undefined),
    checkIfItemExistsOnDb: vi.fn(),
    getDataFromDb: vi.fn(async (): Promise<unknown[]> => []),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: Record<string, unknown>) => handlers.POST,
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
vi.mock("@/data/config/configs", () => ({ getConfigByCategory: () => ({}) }));
vi.mock("@moix197/db/server", () => ({
    checkIfItemExistsOnDb: m.checkIfItemExistsOnDb,
    getDataFromDb: m.getDataFromDb,
    updateItemFromDb: vi.fn(),
    deleteItemFromDb: m.deleteItemFromDb,
}));
vi.mock("@moix197/file_explorer", () => ({
    createFolder: m.createFolder,
    rename: m.rename,
    uploadFile: m.uploadFile,
    getMaxUploadBytes: () => 1024,
}));
vi.mock("@moix197/file_explorer/config", () => ({
    getStorageClient: vi.fn(),
    getFileExplorerConfig: vi.fn(() => ({})),
}));
vi.mock("@moix197/web_auth", () => ({
    getVerifiedSessionUser: vi.fn(async () => ({ id: "u1" })),
    requireUserWithRole: vi.fn(async () => ({ userTenant: m.userTenant, userToken: { id: "u1" } })),
}));
vi.mock("@moix197/web_auth/src/server/membershipCheck", () => ({ checkUpdatePermission: vi.fn(async () => true) }));
vi.mock("@/lib/fileSystemParentAccess", () => ({
    assertParentItemUpdateAccess: vi.fn(async () => undefined),
    getParentCategoryConfig: vi.fn(),
}));
vi.mock("@/lib/fileSystemRenameAccess", () => ({ assertFileSystemRenameAccess: vi.fn(async () => undefined) }));
vi.mock("@/lib/boundedRequestBody", () => ({
    BodyTooLargeError: class BodyTooLargeError extends Error {},
    bodyTooLargeResponse: vi.fn(),
    rejectDeclaredBodyLength: () => null,
    readBoundedFormData: async () => {
        const form = new FormData();
        form.set("file", new Blob(["x"]), "a.txt");
        form.set("parentFolderId", FOLDER);
        form.set("imageCategory", "tasks");
        form.set("tenantId", TENANT);
        return form;
    },
}));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
// The real module first: the upload route's feature check loads the industry
// registry, whose configs need the rest of helpers at import time.
vi.mock("@moix197/helpers", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/helpers")>()),
    ...(await import("@moix197/helpers/src/objectId")),
    ...(await import("@moix197/helpers/src/tenantGuard")),
    roleHasGlobalVisibilityForCategory: () => true,
}));
vi.mock("@moix197/server-helpers", () => ({
    getMembershipTenantId: () => TENANT,
    attachDocumentReference: vi.fn(async () => ({ attached: true })),
    detachDocumentReference: vi.fn(async () => ({ detached: false, reason: "no-reference" })),
}));

import { POST as createFolderPost } from "../app/api/fileSystem/createFolder/route";
import { POST as renamePost } from "../app/api/fileSystem/renameItem/route";
import { POST as fileDeletePost } from "../app/api/fileSystem/delete/route";
import { POST as uploadPost } from "../app/api/upload/route";

type Route = (req: Request) => Promise<unknown>;

function makeUserTenant(status: LifecycleStatus): AuthenticatedUserTenant {
    return { _id: ME, userId: "64b0000000000000000000ff", role: "owner", tenantId: { _id: TENANT, industry: "weddings", status } };
}

function setRequest(body: Record<string, unknown>, status: LifecycleStatus) {
    m.userTenant = makeUserTenant(status);
    m.ctx = { body, userToken: { id: "u1" }, userTenant: m.userTenant };
}

const run = (route: unknown) => (route as Route)(new Request("http://localhost/api", { method: "POST" }));

const ROUTES = [
    { name: "/api/fileSystem/createFolder", route: () => createFolderPost, body: { name: "docs", tenantId: TENANT }, write: () => m.createFolder },
    { name: "/api/fileSystem/renameItem", route: () => renamePost, body: { id: FILE, newName: "b", tenantId: TENANT }, write: () => m.rename },
    { name: "/api/fileSystem/delete", route: () => fileDeletePost, body: { fileId: FILE, activeTenantId: TENANT }, write: () => m.deleteItemFromDb },
    { name: "/api/upload", route: () => uploadPost, body: {}, write: () => m.uploadFile },
];

beforeEach(() => {
    vi.clearAllMocks();
    m.checkIfItemExistsOnDb.mockResolvedValue({ _id: FILE, tenantId: TENANT, uploadedBy: ME, isDirectory: true, name: "docs" });
});

describe.each(ROUTES)("$name on a paused (read-only) tenant", ({ route, body, write }) => {
    it("rejects with the frozen error and writes nothing", async () => {
        setRequest(body, "paused");

        await expect(run(route())).rejects.toThrow(/currently frozen/);
        expect(write()).not.toHaveBeenCalled();
    });

    it("still writes for an active tenant", async () => {
        setRequest(body, "active");

        await run(route());

        expect(write()).toHaveBeenCalled();
    });
});
