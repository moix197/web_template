import type { Migration } from "@moix197/db/server";
import { readProperty } from "@moix197/helpers/src/propertyAccess";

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
    aggregate(pipeline: Record<string, unknown>[], options: { allowDiskUse: true }): { toArray(): Promise<unknown[]> };
    updateMany(filter: Record<string, unknown>, update: { $unset: { deduplicationKey: "" } }): Promise<unknown>;
}

const KEYS = { recipientId: 1, deduplicationKey: 1 } as const;
// The older index had the same (default) name. Reusing it stops an instance
// on the previous release from building the older index again.
const INDEX_NAME = "recipientId_1_deduplicationKey_1";
const GUARD_NAME = "notification_dedup_migration_guard";

/**
 * Where the older index could not build, repeated keys may be stored, and a
 * unique build would fail on every start. The first notification keeps its
 * key (so a retry of the same event is still refused), later ones lose only the key.
 */
async function unsetRepeatedKeys(collection: NotificationIndexCollection): Promise<void> {
    const repeated = await collection
        .aggregate(
            [
                { $match: { deduplicationKey: { $exists: true } } },
                { $sort: { _id: 1 } },
                { $group: { _id: { recipientId: { $ifNull: ["$recipientId", null] }, key: "$deduplicationKey" }, ids: { $push: "$_id" } } },
                { $match: { "ids.1": { $exists: true } } },
                { $project: { _id: 0, laterIds: { $slice: ["$ids", 1, { $size: "$ids" }] } } },
                { $unwind: "$laterIds" },
            ],
            { allowDiskUse: true },
        )
        .toArray();
    if (repeated.length === 0) return;
    const laterIds = repeated.map((row) => readProperty(row, "laterIds"));
    await collection.updateMany({ _id: { $in: laterIds } }, { $unset: { deduplicationKey: "" } });
}

/**
 * Replaces the older dedup index (unique + sparse) with one that covers only
 * notifications that have a `deduplicationKey`. A sparse compound index holds
 * every row with a `recipientId`, so a member could have only one notification
 * without a key.
 * One name cannot hold both indexes, so a temporary guard index (its filter
 * differs because MongoDB refuses two equal ones) keeps repeated keys refused
 * between the drop and the build. Every step can be repeated.
 * System migration over all tenants, like every index change.
 * Runtime: three scans of `notifications` (repeated keys, then two index
 * builds), keeping only the rows with a key.
 */
export function notificationDedupIndexMigration(getCollection: () => NotificationIndexCollection): Migration {
    return {
        id: "2026-12-23-notification-dedup-index",
        up: async () => {
            const collection = getCollection();
            await unsetRepeatedKeys(collection);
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
