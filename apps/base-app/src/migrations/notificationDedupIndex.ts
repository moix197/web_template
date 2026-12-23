import type { Migration } from "@moix197/db/server";

interface StoredIndex {
    name?: string;
    key: unknown;
    sparse?: boolean;
    partialFilterExpression?: unknown;
}

interface DedupIndexOptions {
    name: string;
    unique: true;
    partialFilterExpression: { deduplicationKey: { $type: "string" } | { $exists: true } };
}

/** The slice of the notifications collection the migration needs. */
export interface NotificationIndexCollection {
    indexes(): Promise<StoredIndex[]>;
    createIndex(keys: { recipientId: 1; deduplicationKey: 1 }, options: DedupIndexOptions): Promise<unknown>;
    dropIndex(name: string): Promise<unknown>;
}

const KEYS = { recipientId: 1, deduplicationKey: 1 } as const;
// The older index had the same (default) name. Reusing it stops an instance
// on the previous release from building the older index again.
const INDEX_NAME = "recipientId_1_deduplicationKey_1";
const GUARD_NAME = "notification_dedup_migration_guard";

/**
 * Replaces the older dedup index (unique + sparse) with one that covers only
 * notifications that have a `deduplicationKey`. A sparse compound index holds
 * every row with a `recipientId`, so a member could have only one notification
 * without a key.
 * One name cannot hold both indexes, so a temporary guard index (its filter
 * differs because MongoDB refuses two equal ones) keeps repeated keys refused
 * between the drop and the build. Every step can be repeated.
 * Runtime: two index builds, each one scan of `notifications` holding only the
 * rows with a key.
 */
export function notificationDedupIndexMigration(getCollection: () => NotificationIndexCollection): Migration {
    return {
        id: "2026-12-23-notification-dedup-index",
        up: async () => {
            const collection = getCollection();
            await collection.createIndex(KEYS, {
                name: GUARD_NAME,
                unique: true,
                partialFilterExpression: { deduplicationKey: { $exists: true } },
            });
            const stored = (await collection.indexes()).find(({ name }) => name === INDEX_NAME);
            if (stored && !stored.partialFilterExpression) await collection.dropIndex(INDEX_NAME);
            await collection.createIndex(KEYS, {
                name: INDEX_NAME,
                unique: true,
                partialFilterExpression: { deduplicationKey: { $type: "string" } },
            });
            await collection.dropIndex(GUARD_NAME);
        },
    };
}
