/** Real-Mongo proof that the workspace lookup matches both stored id types and never scans a collection. */
import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import mongoose, { Types } from "mongoose";
import { setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/db";

// setupTestDb already connected mongoose; skip the env-based connection.
vi.mock("../../../utils/connection", () => ({
    connectToDatabase: vi.fn(async () => ({ db: mongoose.connection.db })),
}));

import { getTenantsForUser } from "../../../server/crud";

const USER = new Types.ObjectId("64b0000000000000000000a1");
const OTHER_USER = new Types.ObjectId("64b0000000000000000000a2");
const TENANTS = ["b1", "b2", "b3"].map((id) => new Types.ObjectId(`64b0000000000000000000${id}`));

let handle: TestDbHandle;

function nativeDb() {
    const db = mongoose.connection.db;
    if (!db) throw new Error("not connected");
    return db;
}

beforeAll(async () => {
    handle = await setupTestDb();
    const [a, b, c] = TENANTS;
    await nativeDb().collection("tenants").insertMany(
        TENANTS.map((_id, i) => ({ _id, name: `T${i}`, slug: `t${i}`, isSystem: false })),
    );
    await nativeDb().collection("usertenants").createIndex({ userId: 1, tenantId: 1 });
    await nativeDb().collection("usertenants").insertMany([
        { userId: USER, tenantId: a, role: "owner" },
        { userId: String(USER), tenantId: String(b), role: "editor" }, // legacy string ids
        { userId: OTHER_USER, tenantId: c, role: "owner" },
    ]);
});

afterAll(async () => {
    await teardownTestDb(handle);
});

describe("getTenantsForUser (real Mongo)", () => {
    it("returns the user's workspaces for ObjectId and string ids, and nobody else's", async () => {
        const rows = await getTenantsForUser(String(USER));
        expect(rows.map((r) => [r.slug, r.role]).sort()).toEqual([
            ["t0", "owner"],
            ["t1", "editor"],
        ]);
        expect(rows[0]).not.toHaveProperty("isSystem");
    });

    it("returns nothing for an unknown or malformed user id", async () => {
        expect(await getTenantsForUser("64b0000000000000000000ff")).toEqual([]);
        expect(await getTenantsForUser("not-an-id")).toEqual([]);
    });

    it("reads through indexes only (no collection scan)", async () => {
        await nativeDb().command({ profile: 2 });
        await getTenantsForUser(String(USER));
        await nativeDb().command({ profile: 0 });
        const [entry] = await nativeDb()
            .collection("system.profile")
            .find({ "command.aggregate": "usertenants" })
            .toArray();
        expect(entry?.planSummary).toContain("IXSCAN");
        // Two memberships and their two workspaces; not the third of each.
        expect(entry?.docsExamined).toBe(4);
    });
});
