/**
 * The daily summary of unread notifications: one email per person and UTC day.
 *
 * Each person's summary is claimed in the database before it is sent, so a
 * second trigger, a retry or another app instance finds it taken. Only a
 * summary that surely did not go out is sent again. People are read in batches
 * and the run remembers where it stopped.
 */
import type { NotificationDigestRunState } from "@moix197/helpers/src/types/notificationDigest";
import { logger } from "@moix197/observability/server";
import { sendCustomEmail } from "../../mailer";
import { buildNotificationDigestEmail } from "./digestEmail";
import { classifySendError } from "./sendErrors";
import type { DigestJobResult, NotificationDigest, NotificationDigestDeps } from "./types";

const DAY_MS = 24 * 60 * 60_000;
/** The very first run looks back this far, so it can't send months of old notifications. */
export const FIRST_DIGEST_WINDOW_MS = DAY_MS;
/** No summary ever looks back further than this, e.g. after the setting was off for a while. */
export const MAX_DIGEST_WINDOW_MS = 7 * DAY_MS;
const USERS_PER_BATCH = 100;
const SENDS_PER_SECOND = 10;

interface DigestRun {
    deps: NotificationDigestDeps;
    period: string;
    state: NotificationDigestRunState;
    minNotifications: number;
    startedAt: number;
    now: () => Date;
    sent: number;
    failed: number;
    /** Failed ones that can be sent again in this period. */
    toRetry: number;
    unreachable?: unknown;
}

type Claim = (userId: string) => Promise<boolean>;

function result(run: Pick<DigestRun, "sent" | "failed">, duration: number, message: string, success = true): DigestJobResult {
    return { success, emailsSent: run.sent, emailsFailed: run.failed, duration, message };
}

function outOfTime({ deps, startedAt, now }: DigestRun): boolean {
    return deps.maxRunMs !== undefined && now().getTime() - startedAt >= deps.maxRunMs;
}

/** Where each person's summary starts; people already covered up to the cutoff are left out. */
async function resolveWindows({ deps, state }: DigestRun, userIds: readonly string[]): Promise<Map<string, Date>> {
    const cutoff = state.cutoff.getTime();
    const covered = await deps.store.readCovered(userIds);
    const fallback = state.previousCutoff?.getTime() ?? cutoff - FIRST_DIGEST_WINDOW_MS;
    const windows = userIds.map((userId): [string, Date] => {
        const start = covered.get(userId)?.getTime() ?? fallback;
        return [userId, new Date(Math.max(start, cutoff - MAX_DIGEST_WINDOW_MS))];
    });
    return new Map(windows.filter(([, since]) => since.getTime() < cutoff));
}

async function settleFailure(run: DigestRun, userId: string, error: unknown): Promise<void> {
    const failure = classifySendError(error);
    run.failed++;
    logger.warn("[NotificationDigest] A summary could not be sent", { failure, error: String(error) });
    // It may have gone out: stays claimed, and tomorrow's summary covers it
    if (failure === "unknown") return;
    if (failure === "unreachable") run.unreachable = error;
    run.toRetry++;
    await run.deps.store.markFailed(userId, run.period, { countAttempt: failure === "rejected" });
}

async function sendOne(run: DigestRun, userId: string, digest: NotificationDigest, claim: Claim): Promise<void> {
    const email = buildNotificationDigestEmail(digest);
    if (!(await claim(userId))) return;
    try {
        await sendCustomEmail({ to: digest.to, ...email });
    } catch (error) {
        return settleFailure(run, userId, error);
    }
    run.sent++;
    await run.deps.store.markSent(userId, run.period, run.state.cutoff);
}

/** Sends in small groups at a steady pace. False when the time was up before the end. */
async function sendAll(run: DigestRun, digests: ReadonlyMap<string, NotificationDigest>, claim: Claim): Promise<boolean> {
    const { sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) } = run.deps;
    const entries = [...digests];
    if (outOfTime(run)) return false;
    for (let i = 0; i < entries.length; i += SENDS_PER_SECOND) {
        if (outOfTime(run)) return false;
        const group = entries.slice(i, i + SENDS_PER_SECOND);
        const pause = sleep((1000 * group.length) / SENDS_PER_SECOND);
        const outcomes = await Promise.allSettled(group.map(([userId, digest]) => sendOne(run, userId, digest, claim)));
        const broken = outcomes.find((outcome) => outcome.status === "rejected");
        if (broken) throw broken.reason;
        if (run.unreachable) throw new Error(`the mail server can't be used now: ${String(run.unreachable)}`);
        await pause;
    }
    return true;
}

function loadDigests(run: DigestRun, since: ReadonlyMap<string, Date>): Promise<Map<string, NotificationDigest>> {
    const { deps, state, minNotifications } = run;
    if (since.size === 0) return Promise.resolve(new Map());
    return deps.loadDigests({ since, cutoff: state.cutoff, minNotifications });
}

/** Goes through everyone once, from where the last run of this period stopped. */
async function scanEveryone(run: DigestRun): Promise<boolean> {
    const { deps, period, state } = run;
    let cursor = state.cursor;
    for (;;) {
        const userIds = await deps.listUserIds(cursor, USERS_PER_BATCH);
        const last = userIds.at(-1);
        if (last === undefined) break;
        const since = await resolveWindows(run, userIds);
        const claim: Claim = (userId) => deps.store.claim(userId, period, since.get(userId) ?? state.cutoff);
        if (!(await sendAll(run, await loadDigests(run, since), claim))) return false;
        await deps.store.advanceRun(period, last);
        cursor = last;
    }
    await deps.store.finishScan(period);
    return true;
}

/** Tries the summaries of this period that did not go out once more, with what is unread now. */
async function retryFailed(run: DigestRun): Promise<boolean> {
    const { store } = run.deps;
    let cursor: string | undefined;
    for (;;) {
        const userIds = await store.listFailed(run.period, cursor, USERS_PER_BATCH);
        cursor = userIds.at(-1);
        if (cursor === undefined) return true;
        const digests = await loadDigests(run, await resolveWindows(run, userIds));
        const claim: Claim = (userId) => store.claimRetry(userId, run.period);
        for (const userId of userIds.filter((id) => !digests.has(id))) {
            if (await claim(userId)) await store.markSkipped(userId, run.period);
        }
        if (!(await sendAll(run, digests, claim))) return false;
    }
}

async function openRun(deps: NotificationDigestDeps, minNotifications: number): Promise<DigestRun> {
    const now = deps.now ?? (() => new Date());
    const startedAt = now();
    const period = startedAt.toISOString().slice(0, 10);
    const state = await deps.store.openRun(period);
    return { deps, period, state, minNotifications, startedAt: startedAt.getTime(), now, sent: 0, failed: 0, toRetry: 0 };
}

/** Marks the period done, or asks for a retry (by throwing) when a failed summary can still go out. */
async function closeRun(run: DigestRun, finished: boolean): Promise<void> {
    const { store } = run.deps;
    if (!finished) return;
    if (!(await store.hasOpen(run.period))) return store.completeRun(run.period);
    if (run.toRetry > 0) throw new Error(`${run.toRetry} notification summaries could not be sent and will be tried again`);
}

/**
 * Safe to call as often as wanted: a period that is done returns at once.
 *
 * @param jobData - `minNotifications`: send only from this many unread ones on (default 1)
 */
export async function sendDailyNotificationDigest(
    deps: NotificationDigestDeps,
    jobData?: Record<string, unknown>,
): Promise<DigestJobResult> {
    const nothing = { sent: 0, failed: 0 };
    if (!deps.isEnabled()) return result(nothing, 0, "The daily summary is switched off");
    const problem = deps.findSetupProblem();
    if (problem) {
        logger.warn("[NotificationDigest] Nothing sent", { problem });
        return result(nothing, 0, problem, false);
    }

    const run = await openRun(deps, Math.max(1, Number(jobData?.minNotifications) || 1));
    if (run.state.completedAt) return result(run, 0, `The summary of ${run.period} is already done`);

    const finished = run.state.scannedAt ? await retryFailed(run) : await scanEveryone(run);
    await closeRun(run, finished);

    const duration = run.now().getTime() - run.startedAt;
    logger.info("[NotificationDigest] Run ended", { period: run.period, sent: run.sent, failed: run.failed, finished, duration });
    return result(run, duration, `Sent ${run.sent} summaries (${run.failed} failed)`);
}
