/**
 * The daily summary of unread notifications: one email per person and UTC day.
 *
 * Each person's summary is claimed in the database before it is sent, so a
 * second trigger, a retry or another app instance finds it taken. Only a
 * summary that surely did not go out is sent again. People are read in batches
 * and the run remembers where it stopped; what a day does not reach comes first
 * the next day.
 */
import type { DigestPosition, NotificationDigestRunState } from "@moix197/helpers/src/types/notificationDigest";
import { logger } from "@moix197/observability/server";
import { sendCustomEmail, verifyMailer } from "../../mailer";
import { buildNotificationDigestEmail } from "./digestEmail";
import { classifySendError, describeSendError, type SendFailure } from "./sendErrors";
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
}

/** `skipped`: someone else has it. */
type Outcome = "sent" | "skipped" | SendFailure;
type Claim = (userId: string) => Promise<boolean>;

function result(run: Pick<DigestRun, "sent" | "failed">, duration: number, message: string, success = true): DigestJobResult {
    return { success, emailsSent: run.sent, emailsFailed: run.failed, duration, message };
}

const periodOf = (date: Date) => date.toISOString().slice(0, 10);

/** Also at the end of the day: from then on people belong to the next day's run. */
function outOfTime({ deps, period, startedAt, now }: DigestRun): boolean {
    const time = now();
    return periodOf(time) !== period || (deps.maxRunMs !== undefined && time.getTime() - startedAt >= deps.maxRunMs);
}

/** Where each person's summary starts; people already covered up to the cutoff are left out. */
async function resolveWindows({ deps, state }: DigestRun, userIds: readonly string[]): Promise<Map<string, Date>> {
    const cutoff = state.cutoff.getTime();
    const covered = await deps.store.readCovered(userIds);
    // Never had a summary: whatever is unread since a day before the first run
    const fallback = state.firstCutoff.getTime() - FIRST_DIGEST_WINDOW_MS;
    const windows = userIds.map((userId): [string, Date] => {
        const start = covered.get(userId)?.getTime() ?? fallback;
        return [userId, new Date(Math.max(start, cutoff - MAX_DIGEST_WINDOW_MS))];
    });
    return new Map(windows.filter(([, since]) => since.getTime() < cutoff));
}

async function settleFailure(run: DigestRun, userId: string, error: unknown): Promise<SendFailure> {
    const failure = classifySendError(error);
    run.failed++;
    logger.warn("[NotificationDigest] A summary could not be sent", { failure, error: describeSendError(error) });
    // `unknown` may have gone out: it stays claimed, and tomorrow's summary covers it
    if (failure !== "unknown") await run.deps.store.markFailed(userId, run.period, { countAttempt: failure === "rejected" });
    return failure;
}

async function sendOne(run: DigestRun, userId: string, digest: NotificationDigest, claim: Claim): Promise<Outcome> {
    const email = buildNotificationDigestEmail(digest);
    if (!(await claim(userId))) return "skipped";
    try {
        await sendCustomEmail({ to: digest.to, ...email, sendOnce: true });
    } catch (error) {
        return settleFailure(run, userId, error);
    }
    run.sent++;
    await run.deps.store.markSent(userId, run.period, run.state.cutoff);
    return "sent";
}

/** Waits for the whole group, so no send is left running when one breaks. */
async function sendGroup(run: DigestRun, group: [string, NotificationDigest][], claim: Claim): Promise<Outcome[]> {
    const settled = await Promise.allSettled(group.map(([userId, digest]) => sendOne(run, userId, digest, claim)));
    return settled.map((outcome) => {
        if (outcome.status === "rejected") throw outcome.reason;
        return outcome.value;
    });
}

/** Going on would use up everyone's summary of the day, so the run stops and the queue tries again. */
function stopWhenServerIsDown(outcomes: readonly Outcome[]): void {
    const tried = outcomes.filter((outcome) => outcome !== "skipped");
    const allBroken = tried.length > 0 && tried.every((outcome) => outcome === "unknown");
    if (allBroken || tried.includes("unreachable")) throw new Error("the mail server can't be used now");
}

/**
 * Sends in small groups, by user id, at a steady pace. Each group is read again
 * right before it is sent: someone banned, removed or done reading since the
 * batch was read gets nothing. `onReached` hears after each group up to whom it
 * got. False when the time was up before the end.
 */
async function sendAll(
    run: DigestRun,
    candidates: Iterable<string>,
    since: ReadonlyMap<string, Date>,
    claim: Claim,
    onReached: (userId: string) => Promise<void> = async () => {},
): Promise<boolean> {
    const { sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) } = run.deps;
    const userIds = [...candidates].sort();
    if (outOfTime(run)) return false;
    for (let i = 0; i < userIds.length; i += SENDS_PER_SECOND) {
        if (outOfTime(run)) return false;
        const group = userIds.slice(i, i + SENDS_PER_SECOND);
        const pause = sleep((1000 * group.length) / SENDS_PER_SECOND);
        const digests = await loadDigests(run, new Map([...since].filter(([userId]) => group.includes(userId))));
        stopWhenServerIsDown(await sendGroup(run, [...digests], claim));
        const last = group.at(-1);
        if (last) await onReached(last);
        await pause;
    }
    return true;
}

function loadDigests(run: DigestRun, since: ReadonlyMap<string, Date>): Promise<Map<string, NotificationDigest>> {
    const { deps, state, minNotifications } = run;
    if (since.size === 0) return Promise.resolve(new Map());
    return deps.loadDigests({ since, cutoff: state.cutoff, minNotifications });
}

/** The next people in this period's order, and where that leaves the run. Undefined after the last one. */
async function nextPeople(
    run: DigestRun,
    position: DigestPosition,
): Promise<{ userIds: string[]; position: DigestPosition } | undefined> {
    const { startAfter } = run.state;
    const listed = await run.deps.listUserIds(position.userId || undefined, USERS_PER_BATCH);
    const userIds = position.lap === 1 && startAfter ? listed.filter((id) => id <= startAfter) : listed;
    const last = userIds.at(-1);
    if (last !== undefined) return { userIds, position: { lap: position.lap, userId: last } };
    // Past the end: the people before the starting point are left
    return position.lap === 0 && startAfter ? nextPeople(run, { lap: 1, userId: "" }) : undefined;
}

/** Goes through everyone once, from where the last run of this period stopped. */
async function scanEveryone(run: DigestRun): Promise<boolean> {
    const { deps, period, state } = run;
    let position: DigestPosition = state.position ?? { lap: 0, userId: state.startAfter ?? "" };
    for (;;) {
        const next = await nextPeople(run, position);
        if (!next) break;
        const since = await resolveWindows(run, next.userIds);
        const claim: Claim = (userId) => deps.store.claim(userId, period, since.get(userId) ?? state.cutoff);
        const { lap } = next.position;
        const onReached = (userId: string) => deps.store.advanceRun(period, { lap, userId });
        const candidates = (await loadDigests(run, since)).keys();
        if (!(await sendAll(run, candidates, since, claim, onReached))) return false;
        await deps.store.advanceRun(period, next.position);
        position = next.position;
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
        const since = await resolveWindows(run, userIds);
        const digests = await loadDigests(run, since);
        const claim: Claim = (userId) => store.claimRetry(userId, run.period);
        for (const userId of userIds.filter((id) => !digests.has(id))) {
            if (await claim(userId)) await store.markSkipped(userId, run.period);
        }
        if (!(await sendAll(run, digests.keys(), since, claim))) return false;
    }
}

async function openRun(deps: NotificationDigestDeps, minNotifications: number): Promise<DigestRun> {
    const now = deps.now ?? (() => new Date());
    const startedAt = now();
    const period = periodOf(startedAt);
    const state = await deps.store.openRun(period);
    return { deps, period, state, minNotifications, startedAt: startedAt.getTime(), now, sent: 0, failed: 0 };
}

/**
 * Safe to call as often as wanted: a period that is done returns at once.
 * Throws, so that the queue tries again, when the mail server is down; single
 * summaries that were refused wait for a run some minutes later.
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

    // Before anyone is claimed: a server that is down must not cost people their summary
    await verifyMailer().catch((error: unknown) => {
        throw new Error(`the mail server can't be used now: ${describeSendError(error)}`);
    });
    const finished = (run.state.scannedAt || (await scanEveryone(run))) && (await retryFailed(run));
    if (finished && !(await deps.store.hasOpen(run.period))) await deps.store.completeRun(run.period);

    const duration = run.now().getTime() - run.startedAt;
    logger.info("[NotificationDigest] Run ended", { period: run.period, sent: run.sent, failed: run.failed, finished, duration });
    return result(run, duration, `Sent ${run.sent} summaries (${run.failed} failed)`);
}
