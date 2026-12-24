import { Types } from "mongoose";
import type { NotificationDigestRunState, NotificationDigestStore } from "@moix197/helpers/src/types/notificationDigest";
import type { DigestStatus } from "@moix197/helpers/src/types/statusTypes";
import { connectToDatabase } from "./connection";
import { isDuplicateKeyError } from "./mongoErrors";
import type { DbModel, UpdateSpec } from "./types";

/** Refusals of one summary by the mail server before it is given up for the period. */
export const MAX_DIGEST_ATTEMPTS = 5;
/** A `pending` summary older than this belongs to a run that died: it is not waited for. */
const PENDING_LEASE_MS = 10 * 60_000;
/** Both records are renewed on use; a person's own keeps where their last summary ended. */
const RETENTION_MS = 30 * 24 * 60 * 60_000;

type DigestModel = Pick<DbModel, "find" | "findOne" | "findOneAndUpdate" | "updateOne"> & {
    createIndexes(): PromiseLike<unknown>;
};

interface CreateNotificationDigestStoreParams {
    tenantId: string; // SYSTEM_TENANT_ID
    runModel: DigestModel; // NotificationDigestRun, unique on tenantId+period
    recipientModel: DigestModel; // NotificationDigestRecipient, unique on tenantId+userId
    now?: () => Date;
}

/**
 * The claims are only safe with the unique indexes, so a failed build stops the
 * run. Existing indexes cost nothing; `init()` would keep an old failure forever.
 */
async function ensureIndexes(models: DigestModel[]): Promise<void> {
    await connectToDatabase();
    await Promise.all(models.map((model) => model.createIndexes()));
}

export function createNotificationDigestStore({
    tenantId,
    runModel,
    recipientModel,
    now = () => new Date(),
}: CreateNotificationDigestStoreParams): NotificationDigestStore {
    const tenant = new Types.ObjectId(tenantId);
    const expiresAt = () => new Date(now().getTime() + RETENTION_MS);
    const runOf = (period: string) => ({ tenantId: tenant, period });
    const recipientOf = (userId: string) => ({ tenantId: tenant, userId: new Types.ObjectId(userId) });
    const status = (value: DigestStatus) => value;
    const retryable = { status: status("failed"), attempts: { $lt: MAX_DIGEST_ATTEMPTS } };

    /** Only the claim that is still open may be settled. */
    async function settle(userId: string, period: string, update: UpdateSpec): Promise<void> {
        await recipientModel.updateOne({ ...recipientOf(userId), period, status: status("pending") }, update);
    }

    async function upsertRun(period: string): Promise<NotificationDigestRunState | null> {
        return runModel.findOneAndUpdate<NotificationDigestRunState>(
            runOf(period),
            { $setOnInsert: { cutoff: now(), expiresAt: expiresAt() } },
            { upsert: true, returnDocument: "after" },
        );
    }

    /** A finished run looked at everyone up to its cutoff. */
    async function findPreviousCutoff(period: string): Promise<Date | undefined> {
        const previous = await runModel
            .findOne({ tenantId: tenant, period: { $lt: period }, scannedAt: { $exists: true } })
            .sort({ period: -1 })
            .select("cutoff")
            .lean<{ cutoff: Date }>();
        return previous?.cutoff;
    }

    return {
        async openRun(period) {
            await ensureIndexes([runModel, recipientModel]);
            const run = await upsertRun(period).catch((error: unknown) => {
                // Two first runs raced: the other one's record is there now
                if (isDuplicateKeyError(error)) return upsertRun(period);
                throw error;
            });
            if (!run) throw new Error(`notification digest run "${period}" could not be opened`);
            const { cutoff, cursor, scannedAt, completedAt } = run;
            return {
                cutoff,
                previousCutoff: await findPreviousCutoff(period),
                cursor: cursor ? String(cursor) : undefined,
                scannedAt,
                completedAt,
            };
        },

        async advanceRun(period, userId) {
            await runModel.updateOne(runOf(period), { $max: { cursor: new Types.ObjectId(userId) } });
        },

        async finishScan(period) {
            await runModel.updateOne(runOf(period), { $set: { scannedAt: now() } });
        },

        async completeRun(period) {
            await runModel.updateOne(runOf(period), { $set: { completedAt: now() } });
        },

        async readCovered(userIds) {
            const ids = userIds.map((id) => new Types.ObjectId(id));
            const rows = await recipientModel
                .find({ tenantId: tenant, userId: { $in: ids } })
                .select("userId coveredUntil")
                .lean<{ userId: Types.ObjectId; coveredUntil: Date }[]>();
            return new Map(rows.map((row) => [String(row.userId), row.coveredUntil]));
        },

        async claim(userId, period, since) {
            try {
                // Matches only an older period, so a successful write means this call owns the new one
                await recipientModel.findOneAndUpdate(
                    { ...recipientOf(userId), period: { $lt: period } },
                    {
                        $set: { period, status: status("pending"), attempts: 0, claimedAt: now(), expiresAt: expiresAt() },
                        $setOnInsert: { coveredUntil: since },
                    },
                    { upsert: true, returnDocument: "after" },
                );
                return true;
            } catch (error) {
                // Already claimed for this period → the upsert collides
                if (isDuplicateKeyError(error)) return false;
                throw error;
            }
        },

        async claimRetry(userId, period) {
            const claimed = await recipientModel.findOneAndUpdate(
                { ...recipientOf(userId), period, ...retryable },
                { $set: { status: status("pending"), claimedAt: now() } },
                { returnDocument: "after" },
            );
            return claimed !== null;
        },

        markSent: (userId, period, coveredUntil) =>
            settle(userId, period, { $set: { status: status("sent"), coveredUntil } }),

        markSkipped: (userId, period) => settle(userId, period, { $set: { status: status("skipped") } }),

        markFailed: (userId, period, { countAttempt }) =>
            settle(userId, period, { $set: { status: status("failed") }, $inc: { attempts: countAttempt ? 1 : 0 } }),

        async listFailed(period, afterUserId, limit) {
            const after = afterUserId ? { userId: { $gt: new Types.ObjectId(afterUserId) } } : {};
            const rows = await recipientModel
                .find({ tenantId: tenant, period, ...retryable, ...after })
                .sort({ userId: 1 })
                .select("userId")
                .limit(limit)
                .lean<{ userId: Types.ObjectId }[]>();
            return rows.map((row) => String(row.userId));
        },

        async hasOpen(period) {
            const leaseStart = new Date(now().getTime() - PENDING_LEASE_MS);
            const open = await recipientModel
                .findOne({
                    tenantId: tenant,
                    period,
                    $or: [retryable, { status: status("pending"), claimedAt: { $gt: leaseStart } }],
                })
                .select("_id")
                .lean<object>();
            return open !== null;
        },
    };
}
