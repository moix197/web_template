/**
 * Smoke test — verifies the integration harness boots, connects to
 * the in-memory MongoDB, and can write/read via mongoose.
 */
import { describe, it, expect } from "vitest";
import mongoose from "mongoose";
import { makeTenant } from "@moix197/test-utils/fixtures";
import { useIntegrationDb } from "./setup";

useIntegrationDb();

// Minimal inline schema — just enough to prove the harness works.
// Real integration tests will import app models.
const TenantStub =
    mongoose.models.TenantStub ??
    mongoose.model(
        "TenantStub",
        new mongoose.Schema({
            _id: { type: String },
            status: { type: String },
            industry: { type: String },
            slug: { type: String },
        }),
    );

describe("integration harness smoke test", () => {
    it("writes and reads a tenant via mongoose", async () => {
        const tenant = makeTenant();

        await TenantStub.create(tenant);

        const found = await TenantStub.findById(tenant._id).lean();
        expect(found).toEqual(expect.objectContaining({
            _id: tenant._id,
            status: "active",
            industry: "weddings",
            slug: tenant.slug,
        }));
    });

    it("clears collections between tests (this test sees an empty DB)", async () => {
        const count = await TenantStub.countDocuments();
        expect(count).toBe(0);
    });

    it("running twice produces no leftover state", async () => {
        const tenant = makeTenant();
        await TenantStub.create(tenant);

        const count = await TenantStub.countDocuments();
        expect(count).toBe(1);
    });
});
