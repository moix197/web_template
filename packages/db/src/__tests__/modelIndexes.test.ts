/**
 * Schema-declaration regression tests for the pre-launch index migration.
 *
 * These tests import the actual production models and assert on
 * `Schema.indexes()` output — the list of `[keySpec, options]` tuples the
 * schema declared at module load time. No database is involved.
 *
 * Purpose: lock in the Phase 1 + Phase 2 + Phase 3 index shapes from
 * `plans/PRE_LAUNCH_INDEX_MIGRATION.md` so a future edit cannot silently
 * revert them (e.g. swapping the leading key back to `status`, dropping the
 * TTL, or narrowing or widening the notification dedup index).
 */
import { describe, it, expect } from "vitest";

import Interest from "../../../../apps/base-app/src/data/models/Interest.model";
import Invite from "../../../../apps/base-app/src/data/models/Invites.model";
import Notification from "../../../../apps/base-app/src/data/models/Notification.model";
import RateLimitBucket from "../../../../apps/base-app/src/data/models/RateLimitBucket.model";
import Subscription from "../../../../apps/base-app/src/data/models/Subscription.model";

type DeclaredIndex = [Record<string, unknown>, Record<string, unknown>?];

function indexesOf(model: { schema: { indexes: () => DeclaredIndex[] } }) {
    return model.schema.indexes();
}

function findIndex(
    declared: DeclaredIndex[],
    keySpec: Record<string, unknown>,
): DeclaredIndex | undefined {
    const target = JSON.stringify(keySpec);
    return declared.find(([keys]) => JSON.stringify(keys) === target);
}

describe("Interest model — compound index is tenantId-first", () => {
    const declared = indexesOf(Interest);

    it("declares { tenantId: 1, status: 1 }", () => {
        expect(findIndex(declared, { tenantId: 1, status: 1 })).toBeDefined();
    });

    it("does NOT declare the legacy { status: 1, tenantId: 1 }", () => {
        expect(findIndex(declared, { status: 1, tenantId: 1 })).toBeUndefined();
    });
});

describe("Invite model — expiresAt has a TTL index and no redundant field-level index", () => {
    const declared = indexesOf(Invite);

    const expiresAtIndexes = declared.filter(([keys]) => {
        const k = keys as Record<string, unknown>;
        return Object.keys(k).length === 1 && "expiresAt" in k;
    });

    it("declares exactly one index on expiresAt", () => {
        expect(expiresAtIndexes).toHaveLength(1);
    });

    it("that index has expireAfterSeconds: 0 (TTL)", () => {
        const [, options] = expiresAtIndexes[0] ?? [];
        expect(options).toMatchObject({ expireAfterSeconds: 0 });
    });

    it("field-level index:true on expiresAt is gone from the schema path", () => {
        // mongoose records field-level `index: true` on the path options.
        // If it's still there, it would create a redundant B-tree on the
        // same key alongside the TTL we explicitly declared.
        const path = Invite.schema.path("expiresAt");
        const pathOptions = (path as unknown as { options?: Record<string, unknown> }).options ?? {};
        expect(pathOptions.index).toBeFalsy();
    });
});

describe("Notification model — dedup index is unique over rows that have a key", () => {
    const declared = indexesOf(Notification);

    it("declares { recipientId: 1, deduplicationKey: 1 } unique, partial on a string key, and not sparse", () => {
        const found = findIndex(declared, {
            recipientId: 1,
            deduplicationKey: 1,
        });
        expect(found).toBeDefined();
        const [, options] = found!;
        expect(options).toMatchObject({
            unique: true,
            partialFilterExpression: { deduplicationKey: { $type: "string" } },
        });
        expect(options).not.toHaveProperty("sparse");
    });
});

describe("RateLimitBucket model — own collection, unique tenantId+key", () => {
    // Regression: the older limiter's "ratelimitbuckets" collection has a
    // unique {tenantId, key, windowStart} index and docs that would block
    // building the unique {tenantId, key} index (silent undercounting).
    it("does not use the legacy ratelimitbuckets collection", () => {
        expect(RateLimitBucket.collection.collectionName).toBe("ratelimitcounters");
    });

    it("declares { tenantId: 1, key: 1 } unique and a TTL on expiresAt", () => {
        const declared = indexesOf(RateLimitBucket);
        expect(findIndex(declared, { tenantId: 1, key: 1 })?.[1]).toMatchObject({ unique: true });
        expect(findIndex(declared, { expiresAt: 1 })?.[1]).toMatchObject({ expireAfterSeconds: 0 });
    });
});

describe("Subscription model — pending tenant sync scan index", () => {
    const declared = indexesOf(Subscription);

    it("declares a partial { tenantId: 1, meta.pendingTenantSync.notBefore: 1 } over rows with a marker", () => {
        const index = findIndex(declared, { tenantId: 1, "meta.pendingTenantSync.notBefore": 1 });
        expect(index).toBeDefined();
        expect(index?.[1]).toMatchObject({
            partialFilterExpression: { "meta.pendingTenantSync.notBefore": { $exists: true } },
        });
    });
});
