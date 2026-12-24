/** The leads ("interests") index on a real collection starts with the workspace. */
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { interestModel } from "../../../../../../packages/product/weddings/models/Interest.model";

const Interest = interestModel({ nextSeqId: vi.fn(), acceptUnpickedRecords: vi.fn() });

let db: TestDbHandle;

beforeAll(async () => {
    db = await setupTestDb();
    await Interest.syncIndexes();
});
afterAll(async () => {
    await teardownTestDb(db);
});

it("has tenantId_1_status_1 and not the legacy status_1_tenantId_1", async () => {
    const names = (await Interest.collection.indexes()).map(({ name }) => name);
    expect(names).toContain("tenantId_1_status_1");
    expect(names).not.toContain("status_1_tenantId_1");
});
