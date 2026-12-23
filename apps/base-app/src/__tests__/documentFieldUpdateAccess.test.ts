import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";

// Security regression: an upload with `subFolder` writes a document reference onto
// the parent item, but only `fileSystem:create` and item access were checked, never
// the caller's update permission for that category and field.

const TENANT = "64b000000000000000000001";
const PROJECT = "64b0000000000000000000c1";
const MEMBER = "64b0000000000000000000bb";
const FILE = "64b0000000000000000000f1";

const m = vi.hoisted(() => ({
    userTenant: {} as unknown,
    form: {} as Record<string, string>,
    uploadFile: vi.fn(),
    attachDocumentReference: vi.fn(async () => ({ attached: true })),
}));

vi.mock("@/lib/customApiHandler", () => ({ customApiHandler: (handlers: { POST: unknown }) => handlers.POST }));
vi.mock("@/data/models/models", () => ({
    basicModels: { memberships: { find: () => ({ distinct: async () => [PROJECT] }) } },
}));
vi.mock("@moix197/web_auth", () => ({
    getVerifiedSessionUser: vi.fn(async () => ({ id: "u1", role: "user" })),
    requireUserWithRole: vi.fn(async () => ({ userTenant: m.userTenant, userToken: { id: "u1", role: "user" } })),
}));
vi.mock("@moix197/web_auth/src/server/membershipCheck", () => ({ checkUpdatePermission: vi.fn(async () => true) }));
vi.mock("@moix197/file_explorer", () => ({ uploadFile: m.uploadFile, getMaxUploadBytes: () => 1000 }));
vi.mock("@moix197/file_explorer/config", () => ({ getStorageClient: vi.fn(), getFileExplorerConfig: vi.fn() }));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/db/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/db/server")>()),
    getDataFromDb: vi.fn(async () => [{ _id: PROJECT, tenantId: TENANT }]),
    updateItemFromDb: vi.fn(),
    deleteItemFromDb: vi.fn(),
}));
vi.mock("@moix197/server-helpers", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/server-helpers")>()),
    attachDocumentReference: m.attachDocumentReference,
}));
vi.mock("@/lib/boundedRequestBody", () => ({
    BodyTooLargeError: class BodyTooLargeError extends Error {},
    bodyTooLargeResponse: vi.fn(),
    rejectDeclaredBodyLength: () => null,
    readBoundedFormData: async () => {
        const form = new FormData();
        form.set("file", new Blob(["x"]), "a.pdf");
        for (const [key, value] of Object.entries(m.form)) form.set(key, value);
        return form;
    },
}));

import { POST } from "../app/api/upload/route";
import { setAuthConfig } from "@moix197/auth/config";
import { industryRoleRegistry } from "@/data/roles/registry";

/** `projectLead` plus two roles that may upload files but not (fully) update projects. */
const roles = {
    ...industryRoleRegistry,
    weddings: {
        ...industryRoleRegistry.weddings,
        uploader: { key: "uploader", label: "Uploader", rank: 1, permissions: ["fileSystem:*", "projects:read"] },
        titleEditor: {
            key: "titleEditor",
            label: "Title editor",
            rank: 1,
            permissions: ["fileSystem:*", "projects:*"],
            fieldPermissions: { projects: { update: ["title"] } },
        },
    },
};

const run: (req: Request) => Promise<unknown> = POST;

function upload(role: string, form: Record<string, string> = {}) {
    const member: AuthenticatedUserTenant = {
        _id: MEMBER,
        userId: "64b0000000000000000000ff",
        role,
        tenantId: { _id: TENANT, industry: "weddings", status: "active" },
    };
    m.userTenant = member;
    m.form = { tenantId: TENANT, imageCategory: "projects", parentFolderId: PROJECT, ...form };
    return run(new Request("http://localhost/api/upload", { method: "POST" }));
}

beforeEach(() => {
    vi.clearAllMocks();
    setAuthConfig({ checkIfItemExistsOnDb: null, basicModels: {}, basicConfigs: {}, industryRoleRegistry: roles, secret: "test" });
    m.uploadFile.mockResolvedValue({ _id: FILE, name: "a.pdf" });
});

describe("POST /api/upload into an item's document field", () => {
    it.each([
        ["without update permission for the category", "uploader", "contract"],
        ["whose field whitelist leaves the document out", "titleEditor", "contract"],
        ["naming a document field the category does not have", "projectLead", "anything"],
    ])("refuses a role %s, storing nothing", async (_label, role, subFolder) => {
        await expect(upload(role, { subFolder })).resolves.toEqual({
            err: true,
            message: "You don't have permission to update this document",
        });
        expect(m.uploadFile).not.toHaveBeenCalled();
        expect(m.attachDocumentReference).not.toHaveBeenCalled();
    });

    it("allows a role that may update the field", async () => {
        await upload("projectLead", { subFolder: "contract" });
        expect(m.uploadFile).toHaveBeenCalledTimes(1);
        expect(m.attachDocumentReference).toHaveBeenCalledTimes(1);
    });

    it("still lets a role upload a plain file without update permission", async () => {
        await upload("uploader");
        expect(m.uploadFile).toHaveBeenCalledTimes(1);
        expect(m.attachDocumentReference).not.toHaveBeenCalled();
    });
});
