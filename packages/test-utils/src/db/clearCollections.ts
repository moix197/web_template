import mongoose from "mongoose";

/**
 * Deletes every document from every collection in the active mongoose
 * connection. Does NOT drop the collections or their indexes — index
 * definitions survive, which is what integration tests typically want
 * between cases.
 *
 * Call this in `afterEach` (or `beforeEach`) when the test suite shares a
 * single {@link setupTestDb} handle across multiple test cases.
 *
 * @example
 *   afterEach(async () => {
 *       await clearCollections();
 *   });
 */
export async function clearCollections(): Promise<void> {
    const db = mongoose.connection.db;
    if (!db) {
        // No active connection — nothing to clear. Most likely teardownTestDb
        // has already run, or setupTestDb was never called.
        return;
    }

    const collections = await db.collections();
    await Promise.all(
        collections.map((collection) => collection.deleteMany({})),
    );
}
