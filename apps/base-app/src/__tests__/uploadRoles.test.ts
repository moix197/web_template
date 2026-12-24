import { beforeEach, describe, expect, it, vi } from "vitest";

// The real guard with the example app's roles: who gets past the upload route's permission check.

const TENANT = "64b000000000000000000001";
const USER = "64b0000000000000000000aa";
const m = vi.hoisted(() => ({ role: "" }));

vi.mock("next-auth", () => ({ default: vi.fn(), AuthError: class extends Error {}, CredentialsSignin: class extends Error {} }));
vi.mock("next-auth/jwt", () => ({ getToken: async () => ({ id: "64b0000000000000000000aa", role: "user", account: "a@example.com" }) }));
vi.mock("@/lib/customApiHandler", () => ({ customApiHandler: (handlers: { POST: unknown }) => handlers.POST }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/file_explorer", () => ({ uploadFile: vi.fn(), getMaxUploadBytes: () => 1000 }));
vi.mock("@moix197/file_explorer/config", () => ({ getStorageClient: vi.fn(), getFileExplorerConfig: vi.fn() }));
vi.mock("@/lib/boundedRequestBody", () => ({
    BodyTooLargeError: class BodyTooLargeError extends Error {},
    bodyTooLargeResponse: vi.fn(),
    rejectDeclaredBodyLength: () => null,
    readBoundedFormData: async () => {
        const form = new FormData();
        form.set("tenantId", "64b000000000000000000001");
        return form;
    },
}));

import { POST } from "../app/api/upload/route";
import { setAuthConfig } from "@moix197/web_auth/config";
import { basicConfigs } from "@/data/config/configs";
import { exampleRoleRegistry as industryRoleRegistry } from "./exampleApp/roles";

const upload = () => (POST as unknown as (req: Request) => Promise<{ message: string }>)(new Request("http://localhost/api/upload", { method: "POST" }));

beforeEach(() => {
    setAuthConfig({
        industryRoleRegistry,
        basicConfigs,
        secret: "test",
        checkIfItemExistsOnDb: async ({ category }: { category: string }) =>
            category === "users"
                ? { _id: USER, role: "user", account: "a@example.com" }
                : { _id: "ut1", role: m.role, status: "active", tenantId: { _id: TENANT, industry: "workshop", status: "active" } },
    } as unknown as Parameters<typeof setAuthConfig>[0]);
});

describe("upload, by role", () => {
    // Without a parent item the route stops right after the permission check
    it.each(["owner", "coordinator", "technician", "apprentice"])("%s gets to the check of the item", async (role) => {
        m.role = role;
        await expect(upload()).resolves.toMatchObject({ message: expect.stringContaining("parentFolderId") });
    });

    it("guest is refused", async () => {
        m.role = "guest";
        await expect(upload()).rejects.toMatchObject({ statusCode: 403 });
    });
});
