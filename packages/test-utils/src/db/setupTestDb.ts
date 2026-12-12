import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

/**
 * Handle returned by {@link setupTestDb}. Pass it to {@link teardownTestDb}
 * at the end of the test run to stop the in-memory server and close the
 * mongoose connection.
 */
export interface TestDbHandle {
    /** The running mongodb-memory-server instance. */
    server: MongoMemoryServer;
    /** The connection URI the server is listening on. */
    uri: string;
    /** The active mongoose connection (the default `mongoose.connection`). */
    connection: typeof mongoose.connection;
}

/**
 * Boots an in-memory MongoDB instance via `mongodb-memory-server`, connects
 * mongoose to it, and returns a handle usable for teardown.
 *
 * Intended for integration tests that exercise real mongoose models without
 * requiring Docker or a local Mongo install.
 *
 * ### Important — Windows first-run
 * `mongodb-memory-server` downloads a Mongo binary the first time it runs.
 * Windows Defender scans the download, so the very first invocation on a
 * machine can take 30–60s. Subsequent runs are ~1s. The package's
 * `vitest.config.ts` sets a 60s `hookTimeout` for this reason — don't
 * reduce it without confirming cache warmup.
 *
 * @example
 *   let db: TestDbHandle;
 *   beforeAll(async () => {
 *       db = await setupTestDb();
 *   });
 *   afterAll(async () => {
 *       await teardownTestDb(db);
 *   });
 */
/**
 * mongod binary every suite runs against. mongodb-memory-server 12 defaults to
 * 8.x; pinning the 7.0 line keeps tests on production's server major
 * (`mongo:7.0` in docker-compose) and reuses the already-cached binary.
 */
const TEST_MONGOD_VERSION = "7.0.24";

export async function setupTestDb(): Promise<TestDbHandle> {
    const server = await MongoMemoryServer.create({ binary: { version: TEST_MONGOD_VERSION } });
    const uri = server.getUri();

    await mongoose.connect(uri);

    return {
        server,
        uri,
        connection: mongoose.connection,
    };
}
