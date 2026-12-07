import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    CONNECT_RECHECK_DELAY_MS,
    DEFAULT_RECHECK_INTERVAL_MS,
    RECHECK_BATCH_SIZE,
    RECHECK_CONCURRENCY,
    SESSIONS_PATH,
    createAppSessionChecker,
    createSessionRechecker,
    jitteredDelay,
    parseRecheckIntervalMs,
    toTrackedSession,
    type CheckSessions,
    type TrackedSession,
} from "../sessionRecheck";

const TENANT_ID = "64b7f0c2a1b2c3d4e5f60718";
const SECRET = "s".repeat(32);

function makeId(n: number): string {
    return n.toString(16).padStart(24, "0");
}

function makeSession(n: number, overrides: Partial<TrackedSession> = {}): TrackedSession {
    return { userId: makeId(1_000_000 + n), userTenantId: makeId(n + 1), tenantId: TENANT_ID, ...overrides };
}

function makeLogger() {
    return { warn: vi.fn(), error: vi.fn(), log: vi.fn() };
}

function makeRechecker(sessions: TrackedSession[], checkSessions: CheckSessions) {
    const disconnectMembership = vi.fn();
    const logger = makeLogger();
    const rechecker = createSessionRechecker({
        intervalMs: DEFAULT_RECHECK_INTERVAL_MS,
        listSessions: () => sessions,
        checkSessions,
        disconnectMembership,
        random: () => 0.5, // no jitter offset
        logger,
    });
    return { rechecker, disconnectMembership, logger };
}

describe("parseRecheckIntervalMs", () => {
    it("defaults to 60s when unset", () => {
        expect(parseRecheckIntervalMs(undefined)).toBe(60_000);
        expect(parseRecheckIntervalMs(" ")).toBe(60_000);
    });

    it("accepts an integer within 15s..1h", () => {
        expect(parseRecheckIntervalMs("15000")).toBe(15_000);
        expect(parseRecheckIntervalMs("3600000")).toBe(3_600_000);
    });

    it.each(["0", "-1", "14999", "3600001", "abc", "60000.5", "1e9"])("throws for %j", (raw) => {
        expect(() => parseRecheckIntervalMs(raw)).toThrow(/REALTIME_SESSION_RECHECK_MS/);
    });
});

describe("jitteredDelay", () => {
    it("stays within +/-20% of the interval", () => {
        expect(jitteredDelay(60_000, () => 0)).toBe(48_000);
        expect(jitteredDelay(60_000, () => 0.5)).toBe(60_000);
        expect(jitteredDelay(60_000, () => 0.999999)).toBeLessThanOrEqual(72_000);
    });
});

describe("toTrackedSession", () => {
    it("returns the handshake ids", () => {
        expect(toTrackedSession(makeSession(1))).toEqual(makeSession(1));
    });

    it.each([null, {}, { ...makeSession(1), userTenantId: undefined }, { ...makeSession(1), tenantId: "x" }])(
        "rejects socket data without valid ids %j",
        (data) => {
            expect(toTrackedSession(data)).toBeNull();
        }
    );
});

describe("createSessionRechecker", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    // Finding: a lost /disconnect (realtime restart / timeout) left a banned user connected forever.
    it("disconnects memberships the app reports invalid on the periodic tick", async () => {
        const banned = makeSession(1);
        const active = makeSession(2);
        const checkSessions = vi.fn<CheckSessions>(async () => ({ ok: true, invalidUserTenantIds: [banned.userTenantId] }));
        const { rechecker, disconnectMembership } = makeRechecker([banned, active], checkSessions);

        rechecker.start();
        await vi.advanceTimersByTimeAsync(DEFAULT_RECHECK_INTERVAL_MS - 1);
        expect(checkSessions).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        expect(checkSessions).toHaveBeenCalledWith([banned, active]);
        expect(disconnectMembership).toHaveBeenCalledTimes(1);
        expect(disconnectMembership).toHaveBeenCalledWith(banned.userTenantId);

        await vi.advanceTimersByTimeAsync(DEFAULT_RECHECK_INTERVAL_MS);
        expect(checkSessions).toHaveBeenCalledTimes(2);
        rechecker.stop();
    });

    it("keeps every socket when the app is unreachable, then disconnects once it answers", async () => {
        const banned = makeSession(1);
        const checkSessions = vi
            .fn<CheckSessions>()
            .mockResolvedValueOnce({ ok: false, reason: "HTTP 503" })
            .mockRejectedValueOnce(new Error("ECONNREFUSED"))
            .mockResolvedValue({ ok: true, invalidUserTenantIds: [banned.userTenantId] });
        const { rechecker, disconnectMembership, logger } = makeRechecker([banned], checkSessions);

        rechecker.start();
        await vi.advanceTimersByTimeAsync(DEFAULT_RECHECK_INTERVAL_MS * 2);
        expect(checkSessions).toHaveBeenCalledTimes(2);
        expect(disconnectMembership).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalledTimes(2);

        await vi.advanceTimersByTimeAsync(DEFAULT_RECHECK_INTERVAL_MS);
        expect(disconnectMembership).toHaveBeenCalledWith(banned.userTenantId);
        rechecker.stop();
    });

    it("ignores invalid ids it did not ask about", async () => {
        const checkSessions = vi.fn<CheckSessions>(async () => ({ ok: true, invalidUserTenantIds: [makeId(999)] }));
        const { rechecker, disconnectMembership } = makeRechecker([makeSession(1)], checkSessions);

        await rechecker.recheckAll();

        expect(disconnectMembership).not.toHaveBeenCalled();
    });

    it("dedupes by membership, batches and bounds concurrency", async () => {
        const sessions = Array.from({ length: RECHECK_BATCH_SIZE * 5 }, (_, i) => makeSession(i));
        let inFlight = 0;
        let maxInFlight = 0;
        const checkSessions = vi.fn<CheckSessions>(async () => {
            inFlight++;
            maxInFlight = Math.max(maxInFlight, inFlight);
            await new Promise((r) => setTimeout(r, 10));
            inFlight--;
            return { ok: true, invalidUserTenantIds: [] };
        });
        const { rechecker } = makeRechecker([...sessions, ...sessions.slice(0, 10)], checkSessions);

        const pass = rechecker.recheckAll();
        await vi.advanceTimersByTimeAsync(1_000);
        await pass;

        expect(checkSessions).toHaveBeenCalledTimes(5);
        for (const [batch] of checkSessions.mock.calls) expect(batch.length).toBeLessThanOrEqual(RECHECK_BATCH_SIZE);
        expect(maxInFlight).toBe(RECHECK_CONCURRENCY);
    });

    it("never overlaps two passes", async () => {
        let release: () => void = () => {};
        const checkSessions = vi.fn<CheckSessions>(
            () => new Promise((r) => { release = () => r({ ok: true, invalidUserTenantIds: [] }); })
        );
        const { rechecker } = makeRechecker([makeSession(1)], checkSessions);

        const first = rechecker.recheckAll();
        await rechecker.recheckAll();
        expect(checkSessions).toHaveBeenCalledTimes(1);
        release();
        await first;
    });

    // Finding: handshake auth passed just before the ban committed, /disconnect ran on an empty room.
    it("re-checks a new connection shortly after connect, batching a reconnect storm", async () => {
        const raced = makeSession(1);
        const checkSessions = vi.fn<CheckSessions>(async () => ({ ok: true, invalidUserTenantIds: [raced.userTenantId] }));
        const { rechecker, disconnectMembership } = makeRechecker([], checkSessions);

        rechecker.start();
        rechecker.recheckSoon(raced);
        rechecker.recheckSoon(makeSession(2));
        rechecker.recheckSoon(raced);
        await vi.advanceTimersByTimeAsync(CONNECT_RECHECK_DELAY_MS);

        expect(checkSessions).toHaveBeenCalledTimes(1);
        expect(checkSessions).toHaveBeenCalledWith([raced, makeSession(2)]);
        expect(disconnectMembership).toHaveBeenCalledWith(raced.userTenantId);
        rechecker.stop();
    });

    it("stops scheduling after stop()", async () => {
        const checkSessions = vi.fn<CheckSessions>(async () => ({ ok: true, invalidUserTenantIds: [] }));
        const { rechecker } = makeRechecker([makeSession(1)], checkSessions);

        rechecker.start();
        rechecker.recheckSoon(makeSession(2));
        rechecker.stop();
        await vi.advanceTimersByTimeAsync(DEFAULT_RECHECK_INTERVAL_MS * 3);

        expect(checkSessions).not.toHaveBeenCalled();
    });
});

describe("createAppSessionChecker", () => {
    const batch = [makeSession(1)];

    function makeFetch(response: Partial<Response> | Error) {
        return vi.fn(async () => {
            if (response instanceof Error) throw response;
            return response as Response;
        });
    }

    it("posts the batch with the shared secret and returns the verdict", async () => {
        const fetchImpl = makeFetch({
            ok: true,
            status: 200,
            json: async () => ({ err: false, result: { invalidUserTenantIds: [batch[0].userTenantId] } }),
        });
        const check = createAppSessionChecker({ apiUrl: "http://app.local", wsSecret: SECRET, fetchImpl });

        await expect(check(batch)).resolves.toEqual({ ok: true, invalidUserTenantIds: [batch[0].userTenantId] });
        expect(fetchImpl).toHaveBeenCalledWith(
            `http://app.local${SESSIONS_PATH}`,
            expect.objectContaining({
                method: "POST",
                headers: expect.objectContaining({ "x-ws-secret": SECRET }),
                body: JSON.stringify({ sessions: batch }),
            })
        );
    });

    it.each([
        ["5xx", { ok: false, status: 503 }],
        ["401 (secret mismatch is not a session verdict)", { ok: false, status: 401 }],
        ["malformed body", { ok: true, status: 200, json: async () => ({ result: { invalidUserTenantIds: [{}] } }) }],
        ["network error", new Error("ECONNREFUSED")],
    ])("treats %s as transient (no verdict)", async (_label, response) => {
        const check = createAppSessionChecker({ apiUrl: "http://app.local", wsSecret: SECRET, fetchImpl: makeFetch(response) });
        await expect(check(batch)).resolves.toMatchObject({ ok: false });
    });
});
