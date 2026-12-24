import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose, { Schema } from "mongoose";
import {
    seedTwoIsolatedTenants,
    seedInTwoTenants,
    makeTenant,
    type TestTenant,
} from "../fixtures";
import { setupTestDb, teardownTestDb, type TestDbHandle } from "../db";

describe("fixtures/seedTwoIsolatedTenants", () => {
    it("returns two tenants and two memberships with matching tenantIds", () => {
        const { tenantA, tenantB, userTenantA, userTenantB } =
            seedTwoIsolatedTenants();

        expect(tenantA._id).not.toBe(tenantB._id);
        expect(userTenantA.tenantId).toBe(tenantA._id);
        expect(userTenantB.tenantId).toBe(tenantB._id);
    });

    it("applies independent tenant overrides per side", () => {
        const { tenantA, tenantB } = seedTwoIsolatedTenants(
            { industry: "workshop", slug: "alpha" },
            { industry: "kiosk", slug: "beta" },
        );
        expect(tenantA.industry).toBe("workshop");
        expect(tenantA.slug).toBe("alpha");
        expect(tenantB.industry).toBe("kiosk");
        expect(tenantB.slug).toBe("beta");
    });

    describe("DB round-trip", () => {
        let db: TestDbHandle;
        interface TenantRow {
            _id: mongoose.Types.ObjectId;
            slug: string;
            industry: string;
            status: string;
        }
        let TenantModel: mongoose.Model<TenantRow>;

        beforeAll(async () => {
            db = await setupTestDb();
            const schema = new Schema<TenantRow>({
                slug: { type: String, required: true },
                industry: { type: String, required: true },
                status: { type: String, required: true },
            });
            TenantModel = mongoose.model<TenantRow>("ScenarioTenant", schema);
        });

        afterAll(async () => {
            await teardownTestDb(db);
        });

        it("both seeded tenants survive a real Mongo round-trip", async () => {
            const { tenantA, tenantB } = seedTwoIsolatedTenants();

            await TenantModel.create([
                {
                    _id: new mongoose.Types.ObjectId(tenantA._id),
                    slug: tenantA.slug,
                    industry: tenantA.industry,
                    status: tenantA.status,
                },
                {
                    _id: new mongoose.Types.ObjectId(tenantB._id),
                    slug: tenantB.slug,
                    industry: tenantB.industry,
                    status: tenantB.status,
                },
            ]);

            const fetchedA = await TenantModel.findById(tenantA._id).lean();
            const fetchedB = await TenantModel.findById(tenantB._id).lean();

            expect(fetchedA?.slug).toBe(tenantA.slug);
            expect(fetchedB?.slug).toBe(tenantB.slug);
            expect(fetchedA?._id.toString()).not.toBe(
                fetchedB?._id.toString(),
            );
        });
    });
});

describe("fixtures/seedInTwoTenants", () => {
    it("composes with makeTenant correctly", () => {
        // makeTenant produces objects without a tenantId field of its own,
        // so for a sanity-check composition we use a tiny bespoke factory
        // that DOES carry a tenantId — this mirrors how real domain
        // factories from consumer packages will plug in.
        type Item = { id: string; tenantId?: string; label: string };
        const makeItem = (overrides?: Partial<Item>): Item => ({
            id: "item-id",
            label: "default",
            ...overrides,
        });

        const { tenantA, tenantB, itemA, itemB } = seedInTwoTenants(makeItem);

        expect(itemA.tenantId).toBe(tenantA._id);
        expect(itemB.tenantId).toBe(tenantB._id);
        expect(itemA.tenantId).not.toBe(itemB.tenantId);
    });

    it("applies per-side overrides without leaking tenantId", () => {
        type Item = { tenantId?: string; flag: string };
        const makeItem = (overrides?: Partial<Item>): Item => ({
            flag: "default",
            ...overrides,
        });

        const { tenantA, itemA, itemB } = seedInTwoTenants(
            makeItem,
            { flag: "alpha" },
            { flag: "beta" },
        );
        expect(itemA.flag).toBe("alpha");
        expect(itemB.flag).toBe("beta");
        // Helper still wins on tenantId even if overrides try to set it
        expect(itemA.tenantId).toBe(tenantA._id);
    });

    it("ignores any tenantId in the override (helper always wins)", () => {
        type Item = { tenantId?: string };
        const makeItem = (overrides?: Partial<Item>): Item => ({
            ...overrides,
        });

        const { tenantA, itemA } = seedInTwoTenants(makeItem, {
            tenantId: "WRONG",
        });
        expect(itemA.tenantId).toBe(tenantA._id);
        expect(itemA.tenantId).not.toBe("WRONG");
    });

    it("works with makeTenant itself (degenerate composition)", () => {
        // makeTenant doesn't have a tenantId field, so this just proves
        // the higher-order signature accepts any factory that satisfies
        // the {tenantId?: string} structural shape.
        type T = TestTenant & { tenantId?: string };
        const factory = (o?: Partial<T>) => makeTenant(o) as T;
        const { itemA, itemB } = seedInTwoTenants(factory);
        expect(itemA._id).not.toBe(itemB._id);
    });
});
