import mongoose from "mongoose";
import type { TestDbHandle } from "./setupTestDb";

/**
 * Disconnects mongoose and stops the in-memory MongoDB server started by
 * {@link setupTestDb}. Safe to call multiple times — a no-op on subsequent
 * calls.
 *
 * ### IMPORTANT — Timer cleanup order
 * If a test uses `vi.useFakeTimers()`, it **MUST** call `vi.useRealTimers()`
 * BEFORE calling `teardownTestDb`. `mongodb-memory-server` relies on real
 * timers internally (setTimeout, setImmediate) during shutdown. Tearing down
 * while fake timers are still installed causes the teardown to hang until
 * the Vitest hook timeout, leaking the Mongo child process.
 *
 * Canonical pattern:
 *
 * @example
 *   afterEach(() => {
 *       vi.useRealTimers();
 *   });
 *   afterAll(async () => {
 *       vi.useRealTimers(); // belt-and-suspenders
 *       await teardownTestDb(db);
 *   });
 */
export async function teardownTestDb(handle: TestDbHandle): Promise<void> {
    // Disconnect mongoose first so no pending queries try to hit a stopping server.
    if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
    }
    await handle.server.stop();
}
