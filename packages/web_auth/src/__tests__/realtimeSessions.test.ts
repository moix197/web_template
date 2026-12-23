import { describe, it, expect, vi } from "vitest";
import { setAuthConfig } from "@moix197/auth/config";
import {
    MAX_REALTIME_SESSION_BATCH,
    findInvalidRealtimeSessions,
    isRealtimeServerAuthorized,
    parseRealtimeSessionBatch,
    type GetDataFromDb,
    type RealtimeSession,
} from "../server/realtimeSessions";

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry: {
        weddings: {
            owner: { key: "owner", permissions: ["*"] },
            videographer: { key: "videographer", permissions: ["tasks:read"] },
            guest: { key: "guest", permissions: [] },
        },
    },
    secret: "",
});

const SECRET = "s".repeat(32);
const TENANT_A = "64b000000000000000000001";
const TENANT_B = "64b000000000000000000002";

function makeId(n: number): string {
    return n.toString(16).padStart(24, "0");
}

function makeSession(n: number, overrides: Partial<RealtimeSession> = {}): RealtimeSession {
    return { userId: makeId(0x1000 + n), userTenantId: makeId(0x2000 + n), tenantId: TENANT_A, ...overrides };
}

interface FakeDb {
    users: Record<string, unknown>[];
    userTenants: Record<string, unknown>[];
    tenants: Record<string, unknown>[];
}

/** Fake DB answering from the valid state of `sessions`, then applying `mutate`. */
function makeDb(sessions: RealtimeSession[], mutate: (db: FakeDb) => void = () => {}) {
    const db: FakeDb = {
        users: sessions.map((s) => ({ _id: s.userId, role: "user" })),
        userTenants: sessions.map((s) => ({ _id: s.userTenantId, userId: s.userId, tenantId: s.tenantId, status: "active", role: "owner" })),
        tenants: [{ _id: TENANT_A }, { _id: TENANT_B }],
    };
    mutate(db);
    const getDataFromDb = vi.fn<GetDataFromDb>(async ({ category, data }) => {
        const rows = db[category as keyof FakeDb];
        const inList = (field: string) => ((data[field] as { $in?: string[] } | undefined)?.$in ?? null);
        return rows.filter((row) => {
            const ids = inList("_id");
            const tenants = inList("tenantId");
            if (ids && !ids.includes(String(row._id))) return false;
            if (tenants && !tenants.includes(String(row.tenantId))) return false;
            if (data.status && row.status !== data.status) return false;
            return true;
        });
    });
    return { db, getDataFromDb };
}

describe("isRealtimeServerAuthorized", () => {
    it("accepts the exact secret", () => {
        expect(isRealtimeServerAuthorized(SECRET, SECRET)).toBe(true);
    });

    it.each([
        [null, SECRET],
        ["", SECRET],
        ["x".repeat(32), SECRET],
        [SECRET.slice(1), SECRET],
        [SECRET, undefined],
        ["short", "short"],
    ])("rejects header %j for secret %j", (header, secret) => {
        expect(isRealtimeServerAuthorized(header, secret)).toBe(false);
    });
});

describe("parseRealtimeSessionBatch", () => {
    it("accepts 1..MAX ObjectId-only sessions", () => {
        expect(parseRealtimeSessionBatch({ sessions: [makeSession(1)] })).toEqual([makeSession(1)]);
    });

    it.each([
        ["null body", null],
        ["no sessions", {}],
        ["empty list", { sessions: [] }],
        ["too many", { sessions: Array.from({ length: MAX_REALTIME_SESSION_BATCH + 1 }, (_, i) => makeSession(i)) }],
        ["non-ObjectId", { sessions: [makeSession(1, { tenantId: "abc" })] }],
        ["operator object", { sessions: [{ ...makeSession(1), userId: { $ne: null } }] }],
        ["array entry", { sessions: [[makeSession(1)]] }],
    ])("rejects %s", (_label, body) => {
        expect(parseRealtimeSessionBatch(body)).toBeNull();
    });
});

describe("findInvalidRealtimeSessions", () => {
    const sessions = [makeSession(1), makeSession(2), makeSession(3, { tenantId: TENANT_B })];

    it("keeps valid sessions", async () => {
        const { getDataFromDb } = makeDb(sessions);
        await expect(findInvalidRealtimeSessions(sessions, { models: {}, getDataFromDb })).resolves.toEqual([]);
    });

    it.each([
        ["banned user", (db: FakeDb) => { db.users[0]!.role = "banned"; }],
        ["deleted user", (db: FakeDb) => { db.users.splice(0, 1); }],
        ["paused membership", (db: FakeDb) => { db.userTenants[0]!.status = "paused"; }],
        ["removed membership", (db: FakeDb) => { db.userTenants.splice(0, 1); }],
        ["membership of another user", (db: FakeDb) => { db.userTenants[0]!.userId = makeId(0x9999); }],
        ["membership moved to another tenant", (db: FakeDb) => { db.userTenants[0]!.tenantId = TENANT_B; }],
        // Regression: a demotion to a role the handshake refuses kept the socket.
        ["membership demoted to a refused tenant role", (db: FakeDb) => { db.userTenants[0]!.role = "client"; }],
        ["membership demoted to a role without permissions", (db: FakeDb) => { db.userTenants[0]!.role = "guest"; }],
        ["user demoted to a refused system role", (db: FakeDb) => { db.users[0]!.role = "guest"; }],
        ["membership without a role", (db: FakeDb) => { delete db.userTenants[0]!.role; }],
    ])("reports a %s", async (_label, mutate) => {
        const { getDataFromDb } = makeDb(sessions, mutate);
        await expect(findInvalidRealtimeSessions(sessions, { models: {}, getDataFromDb })).resolves.toEqual([
            sessions[0]!.userTenantId,
        ]);
    });

    it("keeps a session whose roles changed within the admitted roles", async () => {
        const { getDataFromDb } = makeDb(sessions, (db) => {
            db.userTenants[0]!.role = "videographer";
            db.users[0]!.role = "viewer";
            db.users[1]!.role = "owner";
        });
        await expect(findInvalidRealtimeSessions(sessions, { models: {}, getDataFromDb })).resolves.toEqual([]);
    });

    it("reports every member of a deleted tenant", async () => {
        const { getDataFromDb } = makeDb(sessions, (db) => { db.tenants = [{ _id: TENANT_B }]; });
        await expect(findInvalidRealtimeSessions(sessions, { models: {}, getDataFromDb })).resolves.toEqual([
            sessions[0]!.userTenantId,
            sessions[1]!.userTenantId,
        ]);
    });

    it("queries memberships with tenantId + active status and bounded limits", async () => {
        const { getDataFromDb } = makeDb(sessions);
        await findInvalidRealtimeSessions(sessions, { models: {}, getDataFromDb });

        expect(getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "userTenants",
                data: {
                    tenantId: { $in: [TENANT_A, TENANT_B] },
                    _id: { $in: sessions.map((s) => s.userTenantId) },
                    status: "active",
                },
                limit: sessions.length,
            }),
        );
        expect(getDataFromDb).toHaveBeenCalledTimes(3);
    });

    it("throws on a DB failure (no verdict, sockets kept)", async () => {
        const getDataFromDb = vi.fn<GetDataFromDb>(async () => { throw new Error("db down"); });
        await expect(findInvalidRealtimeSessions(sessions, { models: {}, getDataFromDb })).rejects.toThrow("db down");
    });
});
