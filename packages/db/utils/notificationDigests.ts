import { Types } from "mongoose";
import type { DigestPosition, NotificationDigestRunState, NotificationDigestStore } from "@moix197/helpers/src/types/notificationDigest";
import type { DigestStatus } from "@moix197/helpers/src/types/statusTypes";
import { connectToDatabase } from "./connection";
import { isDuplicateKeyError } from "./mongoErrors";
import type { DbModel, UpdateSpec } from "./types";

/** Refusals of one summary by the mail server before it is given up for the period. */
export const MAX_DIGEST_ATTEMPTS = 5;
/** A refused summary waits this long, so its attempts are not used up within one short outage. */
const RETRY_AFTER_MS = 10 * 60_000;
/** Notifications this fresh wait for the next summary: another instance's clock may be a little behind. */
const CUTOFF_MARGIN_MS = 60_000;
/** A `pending` summary older than this belongs to a run that died; a younger one may still be on its way. */
const PENDING_LEASE_MS = 10 * 60_000;
/** Both records are renewed on use; a person's own keeps where their last summary ended. */
const RETENTION_MS = 30 * 24 * 60 * 60_000;

/** Stored as `<lap>:<user id>`, which sorts in the order people are handled. */
interface RunRow extends Omit<NotificationDigestRunState, "firstCutoff" | "position" | "startAfter"> {
    startAfter?: Types.ObjectId;
    position?: string;
}

function readPosition(stored: string | undefined): DigestPosition | undefined {
    if (!stored) return undefined;
    const [lap, userId = ""] = stored.split(":");
    return { lap: lap === "1" ? 1 : 0, userId };
}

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
    const failed = { status: status("failed"), attempts: { $lt: MAX_DIGEST_ATTEMPTS } };
    const ago = (ms: number) => new Date(now().getTime() - ms);
    const retryableNow = () => ({ ...failed, $or: [{ attempts: 0 }, { claimedAt: { $lte: ago(RETRY_AFTER_MS) } }] });

    /** Only the claim that is still open may be settled. */
    async function settle(userId: string, period: string, update: UpdateSpec): Promise<void> {
        await recipientModel.updateOne({ ...recipientOf(userId), period, status: status("pending") }, update);
    }

    /** Where a period that was cut short stopped, so the people behind it come first in the next one. */
    async function findStart(period: string): Promise<Types.ObjectId | undefined> {
        const previous = await runModel
            .findOne({ tenantId: tenant, period: { $lt: period } })
            .sort({ period: -1 })
            .select("scannedAt startAfter position")
            .lean<Pick<RunRow, "scannedAt" | "startAfter" | "position">>();
        if (!previous || previous.scannedAt) return undefined;
        const reached = readPosition(previous.position);
        return reached ? new Types.ObjectId(reached.userId) : previous.startAfter;
    }

    async function upsertRun(period: string): Promise<RunRow | null> {
        const startAfter = await findStart(period);
        return runModel.findOneAndUpdate<RunRow>(
            runOf(period),
            { $setOnInsert: { cutoff: ago(CUTOFF_MARGIN_MS), expiresAt: expiresAt(), ...(startAfter ? { startAfter } : {}) } },
            { upsert: true, returnDocument: "after" },
        );
    }

    async function findFirstCutoff(): Promise<Date | undefined> {
        const first = await runModel.findOne({ tenantId: tenant }).sort({ period: 1 }).select("cutoff").lean<{ cutoff: Date }>();
        return first?.cutoff;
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
            const { cutoff, startAfter, position, scannedAt, completedAt } = run;
            return {
                cutoff,
                firstCutoff: (await findFirstCutoff()) ?? cutoff,
                startAfter: startAfter ? String(startAfter) : undefined,
                position: readPosition(position),
                scannedAt,
                completedAt,
            };
        },

        async advanceRun(period, { lap, userId }) {
            await runModel.updateOne(runOf(period), { $max: { position: `${lap}:${userId}` } });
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
                // Matches only an older period, so a successful write means this call owns the new one.
                // Not while a run of that older period is still sending, or has sent since `since` was read.
                await recipientModel.findOneAndUpdate(
                    {
                        ...recipientOf(userId),
                        period: { $lt: period },
                        coveredUntil: { $lte: since },
                        $or: [{ status: { $ne: status("pending") } }, { claimedAt: { $lte: ago(PENDING_LEASE_MS) } }],
                    },
                    {
                        $set: { period, status: status("pending"), attempts: 0, claimedAt: now(), expiresAt: expiresAt() },
                        $setOnInsert: { coveredUntil: since },
                    },
                    { upsert: true, returnDocument: "after" },
                );
                return true;
            } catch (error) {
                // Not free → the upsert collides with the person's record
                if (isDuplicateKeyError(error)) return false;
                throw error;
            }
        },

        async claimRetry(userId, period) {
            const claimed = await recipientModel.findOneAndUpdate(
                { ...recipientOf(userId), period, ...retryableNow() },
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
                .find({ tenantId: tenant, period, ...retryableNow(), ...after })
                .sort({ userId: 1 })
                .select("userId")
                .limit(limit)
                .lean<{ userId: Types.ObjectId }[]>();
            return rows.map((row) => String(row.userId));
        },

        async hasOpen(period) {
            const open = await recipientModel
                .findOne({
                    tenantId: tenant,
                    period,
                    $or: [failed, { status: status("pending"), claimedAt: { $gt: ago(PENDING_LEASE_MS) } }],
                })
                .select("_id")
                .lean<object>();
            return open !== null;
        },
    };
}
