import { beforeEach, describe, expect, it, vi } from "vitest";
import { setAuthConfig } from "@moix197/web_auth/config";
import { industryRoleRegistry } from "@/data/roles/registry";
import { readWorkspaceItems, updateWorkspaceItem } from "@/lib/workspaceItems";

const TENANT = "64b000000000000000000001";
const ITEM = "64b0000000000000000000a1";

const m = vi.hoisted(() => ({
    ctx: {} as Record<string, unknown>,
    fetchCategoryData: vi.fn(),
    updateItemForCaller: vi.fn(),
}));

vi.mock("@moix197/next-server", async (importActual) => ({ ...(await importActual<object>()), getRequestContext: () => m.ctx }));
vi.mock("@/app/api/getData/fetchers", () => ({ fetchCategoryData: m.fetchCategoryData, SKIPPED_CATEGORIES: ["tenants"] }));
vi.mock("@/app/api/update/updateItem", () => ({ updateItemForCaller: m.updateItemForCaller }));

function actAs(role: string, industry = "weddings") {
    const userTenant = { _id: "ut1", role, tenantId: { _id: TENANT, industry } };
    m.ctx = { tenantId: TENANT, userToken: { id: "u1", role: "user" }, userTenant };
    return userTenant;
}

beforeEach(() => {
    vi.clearAllMocks();
    setAuthConfig({ industryRoleRegistry });
    m.fetchCategoryData.mockResolvedValue({ value: [{ _id: ITEM }], allowed: true, message: "" });
    m.updateItemForCaller.mockResolvedValue({ _id: ITEM });
});

describe("readWorkspaceItems", () => {
    it("reads the category in the workspace the sign-in check resolved", async () => {
        const userTenant = actAs("owner");
        await expect(readWorkspaceItems("contacts", { status: "active" })).resolves.toEqual([{ _id: ITEM }]);
        expect(m.fetchCategoryData).toHaveBeenCalledWith({
            category: "contacts",
            activeTenantId: TENANT,
            filters: `{"status":"active"}`,
            userTenant,
            userToken: m.ctx.userToken,
        });
    });

    it("answers 403 when the role may not read it", async () => {
        actAs("owner");
        m.fetchCategoryData.mockResolvedValue({ value: [], allowed: false, message: "" });
        await expect(readWorkspaceItems("contacts")).rejects.toMatchObject({ statusCode: 403 });
    });

    it.each(["tenants", "shoot_sessions", "auditLogs", "constructor"])("refuses %s, which is not a gym category", async (category) => {
        actAs("owner", "gyms");
        await expect(readWorkspaceItems(category)).rejects.toMatchObject({ statusCode: 403 });
        expect(m.fetchCategoryData).not.toHaveBeenCalled();
    });

    it("needs a workspace membership", async () => {
        m.ctx = { userToken: { id: "u1", role: "owner" }, userTenant: null };
        await expect(readWorkspaceItems("contacts")).rejects.toThrow("No workspace membership");
    });
});

describe("updateWorkspaceItem", () => {
    it("updates as the caller", async () => {
        const userTenant = actAs("owner");
        await updateWorkspaceItem("contacts", ITEM, { name: "Ada" });
        expect(m.updateItemForCaller).toHaveBeenCalledWith(
            { category: "contacts", id: ITEM, data: { name: "Ada" }, activeTenant: { _id: TENANT } },
            m.ctx.userToken,
            userTenant,
        );
    });

    it("answers with what the caller may read, not with the stored document", async () => {
        actAs("owner");
        m.updateItemForCaller.mockResolvedValue({ _id: ITEM, name: "Ada", credentials: { key: "secret" } });
        m.fetchCategoryData.mockResolvedValue({ value: [{ _id: ITEM, name: "Ada" }], allowed: true, message: "" });
        await expect(updateWorkspaceItem("contacts", ITEM, { name: "Ada" })).resolves.toEqual({ _id: ITEM, name: "Ada" });
        expect(m.fetchCategoryData).toHaveBeenCalledWith(expect.objectContaining({ category: "contacts", activeTenantId: TENANT, filters: `{"_id":"${ITEM}"}` }));
    });

    it.each([
        ["the caller may not read the category", () => m.fetchCategoryData.mockResolvedValue({ value: [], allowed: false, message: "" })],
        ["the item is out of the caller's sight now", () => m.fetchCategoryData.mockResolvedValue({ value: [], allowed: true, message: "" })],
        ["another item comes back", () => m.fetchCategoryData.mockResolvedValue({ value: [{ _id: "other", name: "Bob" }], allowed: true, message: "" })],
        ["the read fails after the change was saved", () => m.fetchCategoryData.mockRejectedValue(new Error("db down"))],
    ])("answers with the id alone when %s", async (_name, arrange) => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        actAs("owner");
        m.updateItemForCaller.mockResolvedValue({ _id: ITEM, name: "Ada", notes: "private" });
        arrange();
        await expect(updateWorkspaceItem("contacts", ITEM, { name: "Ada" })).resolves.toEqual({ _id: ITEM });
        log.mockRestore();
    });

    it("a refused or failed update is not hidden", async () => {
        actAs("owner");
        m.updateItemForCaller.mockRejectedValue(new Error("not found"));
        await expect(updateWorkspaceItem("contacts", ITEM, { name: "Ada" })).rejects.toThrow("not found");
        expect(m.fetchCategoryData).not.toHaveBeenCalled();
    });

    it("writes nothing when the role may not update the category", async () => {
        actAs("videographer");
        await expect(updateWorkspaceItem("contacts", ITEM, { name: "Ada" })).rejects.toMatchObject({ statusCode: 403 });
        expect(m.updateItemForCaller).not.toHaveBeenCalled();
    });
});
