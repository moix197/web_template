import { describe, it, expect, vi } from "vitest";
import { buildTenantPinnedRead } from "../tenantPinnedRead";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const OTHER_TENANT = "64b7f0c2a1b2c3d4e5f60799";
const PROJECT = "64b7f0c2a1b2c3d4e5f60730";

const tenantScoped = { schema: { path: (p: string) => (p === "tenantId" ? {} : undefined) } };
const globalModel = { schema: { path: () => undefined } };
const models = { projects: tenantScoped, users: globalModel };

describe("buildTenantPinnedRead", () => {
    it("ANDs the server tenant into reads of tenant-scoped models, overriding a value-supplied tenantId", async () => {
        const read = vi.fn(async () => null);
        const configData = { _id: PROJECT, tenantId: OTHER_TENANT };

        await buildTenantPinnedRead(read, TENANT)({ category: "projects", data: configData, models });

        expect(read).toHaveBeenCalledWith(
            expect.objectContaining({ data: { _id: PROJECT, tenantId: TENANT } }),
        );
        expect(configData.tenantId).toBe(OTHER_TENANT); // caller's object untouched
    });

    it("uses modelKey to find the model and parses JSON string filters", async () => {
        const read = vi.fn(async () => null);
        await buildTenantPinnedRead(read, TENANT)({
            category: "videography_projects",
            modelKey: "projects",
            data: JSON.stringify({ _id: PROJECT }),
            models,
        });
        expect(read).toHaveBeenCalledWith(expect.objectContaining({ data: { _id: PROJECT, tenantId: TENANT } }));
    });

    it("reads models without a tenantId path unchanged", async () => {
        const read = vi.fn(async () => null);
        await buildTenantPinnedRead(read, TENANT)({ category: "users", data: { _id: PROJECT }, models });
        expect(read).toHaveBeenCalledWith(expect.objectContaining({ data: { _id: PROJECT } }));
    });
});
