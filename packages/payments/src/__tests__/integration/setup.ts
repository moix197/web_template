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
import { setDatabaseConfig } from "@moix197/db/server";

let db: TestDbHandle;

export function useIntegrationDb() {
    beforeAll(async () => {
        db = await setupTestDb();
        // The @moix197/db functions call connectToDatabase() internally,
        // which requires a DB name via config. Set it so the call succeeds.
        // Since mongoose is already connected by setupTestDb, the
        // connectToDatabase call will just re-use the existing connection.
        setDatabaseConfig("test");
        process.env.DB_CONN_STRING = db.uri;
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
