import mongoose from "mongoose";
import { MongoMemoryReplSet, MongoMemoryServer } from "mongodb-memory-server";
import { TEST_MONGOD_VERSION } from "./mongodVersion";

/**
 * Handle returned by {@link setupTestDb}. Pass it to {@link teardownTestDb}
 * at the end of the test run to stop the in-memory server and close the
 * mongoose connection.
 */
export interface TestDbHandle {
    /** The running mongodb-memory-server instance. */
    server: MongoMemoryServer | MongoMemoryReplSet;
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
 * `transactions`: a one-member replica set, for code that writes in transactions.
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
export async function setupTestDb({ transactions = false }: { transactions?: boolean } = {}): Promise<TestDbHandle> {
    const binary = { version: TEST_MONGOD_VERSION };
    const server = transactions
        ? await MongoMemoryReplSet.create({ binary, replSet: { count: 1 } })
        : await MongoMemoryServer.create({ binary });
    const uri = server.getUri();

    await mongoose.connect(uri);

    return {
        server,
        uri,
        connection: mongoose.connection,
    };
}
