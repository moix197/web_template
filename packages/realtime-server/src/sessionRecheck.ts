import { isObjectIdString } from "./security.js";

/**
 * Periodic re-validation of connected sockets against the app.
 *
 * POST /disconnect is best effort: a call lost while this server restarts, or
 * a handshake whose auth passed just before a ban committed (the socket joins
 * its rooms after /disconnect ran on an empty room), would leave a revoked
 * session connected. Every connected membership is therefore re-checked on a
 * jittered interval, and once shortly after connect. Only a definitive
 * "invalid" verdict from the app disconnects; an unreachable app keeps every
 * socket and the next tick retries.
 *
 * One runner: periodic passes and connect-time flushes never overlap (a flush
 * due during a pass runs right after it), so at most RECHECK_CONCURRENCY
 * batches are in flight. A verdict is applied only to memberships with no
 * socket connected after its batch was sent; otherwise the membership is
 * re-queued (the verdict may predate a re-activation).
 */

export const DEFAULT_RECHECK_INTERVAL_MS = 60_000;
export const MIN_RECHECK_INTERVAL_MS = 15_000;
export const MAX_RECHECK_INTERVAL_MS = 3_600_000;
/** Must not exceed the app's MAX_REALTIME_SESSION_BATCH (POST /api/realtime/sessions). */
export const RECHECK_BATCH_SIZE = 100;
/** Batches in flight at once, so thousands of sockets never stampede the app. */
export const RECHECK_CONCURRENCY = 2;
/** Delay before re-checking new connections; coalesces reconnect storms into batches. */
export const CONNECT_RECHECK_DELAY_MS = 2_000;
/** While the app stays unreachable, the outage warning repeats once per this many passes. */
export const OUTAGE_LOG_EVERY_PASSES = 10;
const JITTER_RATIO = 0.2;
const SESSIONS_FETCH_TIMEOUT_MS = 5_000;
export const SESSIONS_PATH = "/api/realtime/sessions";

/** Identity a socket proved at handshake (socket.data). */
export interface TrackedSession {
    userId: string;
    userTenantId: string;
    tenantId: string;
}

export type SessionVerdict =
    | { ok: true; invalidUserTenantIds: string[] }
    | { ok: false; reason: string };

export type CheckSessions = (batch: TrackedSession[]) => Promise<SessionVerdict>;

type Logger = Pick<Console, "warn" | "error" | "log">;

/** REALTIME_SESSION_RECHECK_MS: unset = 60s; throws outside 15s..1h so a typo can't disable revocation. */
export function parseRecheckIntervalMs(raw: string | undefined): number {
    if (raw == null || raw.trim() === "") return DEFAULT_RECHECK_INTERVAL_MS;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < MIN_RECHECK_INTERVAL_MS || value > MAX_RECHECK_INTERVAL_MS) {
        throw new Error(
            `REALTIME_SESSION_RECHECK_MS must be an integer between ${MIN_RECHECK_INTERVAL_MS} and ${MAX_RECHECK_INTERVAL_MS} (ms)`
        );
    }
    return value;
}

/** Socket data is trusted only when all three ids are ObjectId strings (set by the handshake). */
export function toTrackedSession(data: unknown): TrackedSession | null {
    if (!data || typeof data !== "object") return null;
    const { userId, userTenantId, tenantId } = data as Record<string, unknown>;
    if (!isObjectIdString(userId) || !isObjectIdString(userTenantId) || !isObjectIdString(tenantId)) return null;
    return { userId, userTenantId, tenantId };
}

export function jitteredDelay(intervalMs: number, random: () => number): number {
    return Math.round(intervalMs * (1 - JITTER_RATIO + 2 * JITTER_RATIO * random()));
}

function uniqueByMembership(sessions: TrackedSession[]): TrackedSession[] {
    return [...new Map(sessions.map((s) => [s.userTenantId, s])).values()];
}

function chunk<T>(items: T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
}

async function runWithConcurrency<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
    const pending = items.values(); // shared by all lanes: each item is taken once, in order
    const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
        for (let step = pending.next(); !step.done; step = pending.next()) await worker(step.value);
    });
    await Promise.all(lanes);
}

function isVerdictBody(value: unknown): value is { result: { invalidUserTenantIds: string[] } } {
    const ids = (value as { result?: { invalidUserTenantIds?: unknown } } | null)?.result?.invalidUserTenantIds;
    return Array.isArray(ids) && ids.every(isObjectIdString);
}

/** POSTs one batch to the app's WS_SECRET-protected session endpoint. Never throws. */
export function createAppSessionChecker({
    apiUrl,
    wsSecret,
    fetchImpl = fetch,
}: {
    apiUrl: string;
    wsSecret: string;
    fetchImpl?: typeof fetch;
}): CheckSessions {
    return async (batch) => {
        try {
            const resp = await fetchImpl(`${apiUrl}${SESSIONS_PATH}`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "x-ws-secret": wsSecret },
                body: JSON.stringify({ sessions: batch }),
                signal: AbortSignal.timeout(SESSIONS_FETCH_TIMEOUT_MS),
            });
            if (!resp.ok) return { ok: false, reason: `HTTP ${resp.status}` };
            const body: unknown = await resp.json();
            if (!isVerdictBody(body)) return { ok: false, reason: "malformed response" };
            return { ok: true, invalidUserTenantIds: body.result.invalidUserTenantIds };
        } catch (error) {
            return { ok: false, reason: errorClass(error) };
        }
    };
}

/** Error class only (e.g. "TimeoutError", "TypeError"): messages can be long or carry URLs. */
function errorClass(error: unknown): string {
    return error instanceof Error ? error.name : "request failed";
}

export interface SessionRechecker {
    start(): void;
    stop(): void;
    /** Record a new connection and queue its membership for a re-check shortly after (batched). */
    recheckSoon(session: TrackedSession): void;
    /** One full pass over every connected session (exposed for tests). */
    recheckAll(): Promise<void>;
}

/** Per-pass failure counts, logged once per pass instead of once per batch. */
interface PassStats {
    batches: number;
    failedBatches: number;
    keptMemberships: number;
    lastReason: string;
}

/**
 * Outage logging: the first failing pass warns, a persisting outage warns
 * once per OUTAGE_LOG_EVERY_PASSES passes, and the first clean pass logs recovery.
 */
function createOutageReporter(logger: Logger) {
    let failingPasses = 0;
    return (stats: PassStats) => {
        if (stats.failedBatches === 0) {
            if (failingPasses > 0) {
                logger.log(`[WS] session re-check recovered after ${failingPasses} failing pass(es)`);
            }
            failingPasses = 0;
            return;
        }
        failingPasses++;
        if (failingPasses !== 1 && failingPasses % OUTAGE_LOG_EVERY_PASSES !== 0) return;
        logger.warn(
            `[WS] session re-check skipped: ${stats.failedBatches}/${stats.batches} batches failed, ` +
                `${stats.keptMemberships} memberships kept (last error: ${stats.lastReason}; ` +
                `failing pass #${failingPasses})`
        );
    };
}

export function createSessionRechecker({
    intervalMs,
    listSessions,
    checkSessions,
    disconnectMembership,
    random = Math.random,
    now = Date.now,
    logger = console,
}: {
    intervalMs: number;
    listSessions: () => TrackedSession[];
    checkSessions: CheckSessions;
    disconnectMembership: (userTenantId: string) => void;
    random?: () => number;
    now?: () => number;
    logger?: Logger;
}): SessionRechecker {
    let tickTimer: ReturnType<typeof setTimeout> | undefined;
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    let stopped = true;
    /** The single runner; passes and flushes only ever run inside it. */
    let runner: Promise<void> | undefined;
    let fullPassRequested = false;
    let fullPassRunning = false;
    /** Queued by recheckSoon, not yet due (CONNECT_RECHECK_DELAY_MS). */
    const pending = new Map<string, TrackedSession>();
    /** Due for a check on the runner's next iteration. */
    const due = new Map<string, TrackedSession>();
    /** Latest connect time per membership (pruned on each full pass). */
    const lastConnectAt = new Map<string, number>();
    const reportPass = createOutageReporter(logger);

    function queue(session: TrackedSession): void {
        if (stopped) return;
        pending.set(session.userTenantId, session);
        if (flushTimer) return;
        flushTimer = setTimeout(() => {
            flushTimer = undefined;
            for (const [id, s] of pending) due.set(id, s);
            pending.clear();
            requestRun().catch((error: unknown) => logger.error("[WS] connect re-check failed:", error));
        }, CONNECT_RECHECK_DELAY_MS);
        flushTimer.unref?.();
    }

    /** True when a socket of this membership connected at/after `sentAt` (the verdict may be stale). */
    function connectedSince(userTenantId: string, sentAt: number): boolean {
        const connectedAt = lastConnectAt.get(userTenantId);
        return connectedAt !== undefined && connectedAt >= sentAt;
    }

    function applyVerdict(batch: TrackedSession[], invalidIds: string[], sentAt: number): void {
        const asked = new Map(batch.map((s) => [s.userTenantId, s]));
        for (const id of invalidIds) {
            const session = asked.get(id);
            if (!session) continue;
            if (connectedSince(id, sentAt)) {
                queue(session); // reconnected after the request: re-check instead of trusting it
                continue;
            }
            disconnectMembership(id);
            logger.log(`[WS] session re-check: disconnected revoked membership ${id}`);
        }
    }

    async function checkBatch(batch: TrackedSession[], stats: PassStats): Promise<void> {
        const sentAt = now();
        const verdict = await checkSessions(batch).catch(
            (error: unknown): SessionVerdict => ({ ok: false, reason: errorClass(error) })
        );
        if (!verdict.ok) {
            // App unreachable or erroring: keep every socket, retry next tick.
            stats.failedBatches++;
            stats.keptMemberships += batch.length;
            stats.lastReason = verdict.reason;
            return;
        }
        applyVerdict(batch, verdict.invalidUserTenantIds, sentAt);
    }

    async function checkSessionsInBatches(sessions: TrackedSession[]): Promise<void> {
        const batches = chunk(uniqueByMembership(sessions), RECHECK_BATCH_SIZE);
        const stats: PassStats = { batches: batches.length, failedBatches: 0, keptMemberships: 0, lastReason: "" };
        await runWithConcurrency(batches, RECHECK_CONCURRENCY, (batch) => checkBatch(batch, stats));
        reportPass(stats);
    }

    /** Connected sessions; drops connect times of memberships that no longer have a socket. */
    function listConnectedSessions(): TrackedSession[] {
        const sessions = listSessions();
        const connected = new Set(sessions.map((s) => s.userTenantId));
        for (const id of lastConnectAt.keys()) if (!connected.has(id)) lastConnectAt.delete(id);
        return sessions;
    }

    /** One iteration: a full pass (folding in due connect checks) or a flush of due checks. */
    async function runOnce(): Promise<void> {
        const full = fullPassRequested;
        fullPassRequested = false;
        fullPassRunning = full;
        const sessions = [...due.values()];
        due.clear();
        try {
            await checkSessionsInBatches(full ? [...sessions, ...listConnectedSessions()] : sessions);
        } finally {
            fullPassRunning = false;
        }
    }

    async function drain(): Promise<void> {
        while (fullPassRequested || due.size > 0) await runOnce();
    }

    function requestRun(): Promise<void> {
        if (!runner) {
            runner = drain().finally(() => {
                runner = undefined;
            });
        }
        return runner;
    }

    function recheckAll(): Promise<void> {
        // A full pass already in flight or queued covers this request: never stack passes.
        if (fullPassRunning || fullPassRequested) return Promise.resolve();
        fullPassRequested = true;
        return requestRun();
    }

    function scheduleTick(): void {
        if (stopped) return;
        tickTimer = setTimeout(async () => {
            await recheckAll().catch((error: unknown) => logger.error("[WS] session re-check failed:", error));
            scheduleTick();
        }, jitteredDelay(intervalMs, random));
        tickTimer.unref?.();
    }

    return {
        start() {
            if (!stopped) return;
            stopped = false;
            scheduleTick();
        },
        stop() {
            stopped = true;
            clearTimeout(tickTimer);
            clearTimeout(flushTimer);
            flushTimer = undefined;
            pending.clear();
            due.clear();
            lastConnectAt.clear();
        },
        recheckSoon(session) {
            if (stopped) return;
            lastConnectAt.set(session.userTenantId, now());
            queue(session);
        },
        recheckAll,
    };
}
