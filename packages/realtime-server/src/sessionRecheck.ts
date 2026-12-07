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
    let next = 0;
    const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) await worker(items[next++]);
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
            return { ok: false, reason: (error as Error)?.message || "request failed" };
        }
    };
}

export interface SessionRechecker {
    start(): void;
    stop(): void;
    /** Queue one session for a re-check shortly after connect (batched). */
    recheckSoon(session: TrackedSession): void;
    /** One full pass over every connected session (exposed for tests). */
    recheckAll(): Promise<void>;
}

export function createSessionRechecker({
    intervalMs,
    listSessions,
    checkSessions,
    disconnectMembership,
    random = Math.random,
    logger = console,
}: {
    intervalMs: number;
    listSessions: () => TrackedSession[];
    checkSessions: CheckSessions;
    disconnectMembership: (userTenantId: string) => void;
    random?: () => number;
    logger?: Logger;
}): SessionRechecker {
    let tickTimer: ReturnType<typeof setTimeout> | undefined;
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let stopped = true;
    const pending = new Map<string, TrackedSession>();

    async function checkBatch(batch: TrackedSession[]): Promise<void> {
        const verdict = await checkSessions(batch).catch(
            (error: unknown): SessionVerdict => ({ ok: false, reason: String(error) })
        );
        if (!verdict.ok) {
            // App unreachable or erroring: keep every socket, retry next tick.
            logger.warn(`[WS] session re-check skipped for ${batch.length} sessions: ${verdict.reason}`);
            return;
        }
        const asked = new Set(batch.map((s) => s.userTenantId));
        for (const id of verdict.invalidUserTenantIds) {
            if (!asked.has(id)) continue;
            disconnectMembership(id);
            logger.log(`[WS] session re-check: disconnected revoked membership ${id}`);
        }
    }

    async function checkSessionsInBatches(sessions: TrackedSession[]): Promise<void> {
        const batches = chunk(uniqueByMembership(sessions), RECHECK_BATCH_SIZE);
        await runWithConcurrency(batches, RECHECK_CONCURRENCY, checkBatch);
    }

    async function recheckAll(): Promise<void> {
        if (running) return; // previous pass still in flight: never overlap
        running = true;
        try {
            await checkSessionsInBatches(listSessions());
        } finally {
            running = false;
        }
    }

    function scheduleTick(): void {
        if (stopped) return;
        tickTimer = setTimeout(async () => {
            await recheckAll().catch((error: unknown) => logger.error("[WS] session re-check failed:", error));
            scheduleTick();
        }, jitteredDelay(intervalMs, random));
        tickTimer.unref?.();
    }

    async function flushPending(): Promise<void> {
        flushTimer = undefined;
        const sessions = [...pending.values()];
        pending.clear();
        await checkSessionsInBatches(sessions);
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
        },
        recheckSoon(session) {
            if (stopped) return;
            pending.set(session.userTenantId, session);
            if (flushTimer) return;
            flushTimer = setTimeout(() => {
                flushPending().catch((error: unknown) => logger.error("[WS] connect re-check failed:", error));
            }, CONNECT_RECHECK_DELAY_MS);
            flushTimer.unref?.();
        },
        recheckAll,
    };
}
