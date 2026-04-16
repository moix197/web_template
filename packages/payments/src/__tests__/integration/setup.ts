/**
 * Shared setup/teardown for payment integration tests.
 *
 * Import this in each integration test file and wire into
 * beforeAll / afterAll / beforeEach.
 *
 * Uses `mongodb-memory-server` via `@moix197/test-utils/db`.
 * The first run on a machine may be slow (binary download +
 * Windows Defender scan) — the vitest config sets a generous
 * hookTimeout to account for this.
 */
import { beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import {
    setupTestDb,
    teardownTestDb,
    clearCollections,
    type TestDbHandle,
} from "@moix197/test-utils/db";
import { connectToDatabase } from "@moix197/db/server";

let db: TestDbHandle;

export function useIntegrationDb() {
    beforeAll(async () => {
        db = await setupTestDb();
        // Tell @moix197/db about the in-memory URI and db name so its
        // CRUD functions use the test database automatically.
        await connectToDatabase(db.uri, "test");
    });

    afterAll(async () => {
        vi.useRealTimers();
        await teardownTestDb(db);
    });

    beforeEach(async () => {
        await clearCollections();
    });

    afterEach(() => {
        vi.useRealTimers();
    });
}
