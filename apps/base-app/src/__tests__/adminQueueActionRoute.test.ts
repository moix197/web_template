import { describe, it, expect, vi, beforeEach } from "vitest";

// Characterization of POST /api/admin/queue/[action]: owner auth first, then
// the path action allowlist, then the body (confirm → queueName → jobId).
// Malformed input never reaches QueueManager and keeps its error key/args.

const SYSTEM_TENANT = "64b000000000000000000009";

const m = vi.hoisted(() => ({
    requireUserWithRole: vi.fn(),
    drainQueue: vi.fn(),
    retryJob: vi.fn(),
    removeJob: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: (req: Request) => unknown }) => handlers.POST,
}));
vi.mock("@moix197/next-server", () => ({
    UserFacingError: class UserFacingError extends Error {
        constructor(
            public readonly params: { key: string; args?: Record<string, unknown>; statusCode?: number },
        ) {
            super(params.key);
        }
    },
}));
vi.mock("@/lib/systemTenant", () => ({ requireSystemTenantId: () => SYSTEM_TENANT }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/web_auth", () => ({ requireUserWithRole: m.requireUserWithRole }));
vi.mock("@moix197/helpers/src/server/appSecrets", () => ({ getSessionSecret: () => "secret" }));
vi.mock("@moix197/queue/server", async () => {
    const names = await import("@moix197/queue/src/queueNames");
    return {
        VALID_QUEUE_NAMES: names.VALID_QUEUE_NAMES,
        isValidQueueName: names.isValidQueueName,
        QueueManager: { drainQueue: m.drainQueue, retryJob: m.retryJob, removeJob: m.removeJob },
    };
});

import { POST } from "../app/api/admin/queue/[action]/route";

const VALID_NAMES = "emails, scheduled, subscriptions, notifications, ai_pipeline, email_ingest";

type RouteHandler = (req: Request) => Promise<unknown>;
const handler = POST as unknown as RouteHandler;

/** Raw text body, so invalid JSON and `null` can be sent as-is. */
const callRaw = (action: string, rawBody: string) =>
    handler(
        new Request(`http://localhost/api/admin/queue/${action}`, { method: "POST", body: rawBody }),
    );
const call = (action: string, body: unknown) => callRaw(action, JSON.stringify(body));

async function expectUserError(promise: Promise<unknown>, params: Record<string, unknown>) {
    await expect(promise).rejects.toMatchObject({ params });
}

function expectNoQueueCall() {
    expect(m.drainQueue).not.toHaveBeenCalled();
    expect(m.retryJob).not.toHaveBeenCalled();
    expect(m.removeJob).not.toHaveBeenCalled();
}

beforeEach(() => {
    vi.clearAllMocks();
    m.requireUserWithRole.mockResolvedValue({ userToken: { id: "u1" } });
});

describe("POST /api/admin/queue/[action] auth and action", () => {
    it("checks the owner role against the system tenant before anything else", async () => {
        m.requireUserWithRole.mockRejectedValue(new Error("forbidden"));

        await expect(call("drain", { confirm: true, queueName: "emails" })).rejects.toThrow("forbidden");
        expect(m.requireUserWithRole).toHaveBeenCalledWith(
            expect.objectContaining({
                allowedSystemRoles: ["owner"],
                allowedTenantRoles: ["owner"],
                category: "userTenants",
                data: { tenantId: SYSTEM_TENANT },
                populate: { path: "tenantId" },
            }),
        );
        expectNoQueueCall();
    });

    it("rejects an unknown action before reading the body", async () => {
        await expectUserError(callRaw("explode", "not json"), {
            key: "errors.invalidQueueAction",
            args: { validActions: "drain, retry, remove" },
            statusCode: 400,
        });
        expectNoQueueCall();
    });
});

describe("POST /api/admin/queue/[action] confirm", () => {
    it.each([
        ["confirm as a string", JSON.stringify({ confirm: "true", queueName: "emails" })],
        ["confirm missing", JSON.stringify({ queueName: "emails" })],
        ["confirm 1", JSON.stringify({ confirm: 1, queueName: "emails" })],
        ["empty object", "{}"],
        ["null body", "null"],
        ["array body", "[]"],
        ["string body", JSON.stringify("confirm")],
        ["invalid JSON", "{confirm: true"],
        ["empty body", ""],
    ])("%s → 400 errors.confirmationRequired", async (_label, raw) => {
        await expectUserError(callRaw("drain", raw), {
            key: "errors.confirmationRequired",
            statusCode: 400,
        });
        expectNoQueueCall();
    });
});

describe("POST /api/admin/queue/[action] queueName", () => {
    it.each([
        ["missing", { confirm: true }],
        ["a number", { confirm: true, queueName: 5 }],
        ["an operator object", { confirm: true, queueName: { $ne: null } }],
        ["null", { confirm: true, queueName: null }],
        ["not allowlisted", { confirm: true, queueName: "nope" }],
        ["empty", { confirm: true, queueName: "" }],
    ])("%s → 400 errors.invalidQueueName with the valid names", async (_label, body) => {
        await expectUserError(call("drain", body), {
            key: "errors.invalidQueueName",
            args: { validNames: VALID_NAMES },
            statusCode: 400,
        });
        expectNoQueueCall();
    });

    it("checks confirm before queueName", async () => {
        await expectUserError(call("drain", { confirm: false, queueName: 5 }), {
            key: "errors.confirmationRequired",
        });
    });
});

describe("POST /api/admin/queue/[action] jobId", () => {
    it.each([
        ["retry", "a number", 5],
        ["retry", "an operator object", { $ne: null }],
        ["retry", "empty", ""],
        ["retry", "missing", undefined],
        ["remove", "a number", 5],
        ["remove", "missing", undefined],
    ])("%s with jobId %s → 400 errors.jobIdRequired", async (action, _label, jobId) => {
        await expectUserError(call(action, { confirm: true, queueName: "emails", jobId }), {
            key: "errors.jobIdRequired",
            args: { action },
            statusCode: 400,
        });
        expectNoQueueCall();
    });

    it("drain ignores a non-string jobId and drains the queue", async () => {
        const res = await call("drain", { confirm: true, queueName: "emails", jobId: 5 });

        expect(res).toEqual({
            result: { action: "drain", queueName: "emails", jobId: undefined, ok: true },
            message: 'Drained queue "emails"',
        });
        expect(m.drainQueue).toHaveBeenCalledWith("emails");
        expect(m.retryJob).not.toHaveBeenCalled();
    });

    it("retry passes the string jobId and ignores extra keys", async () => {
        const res = await call("retry", { confirm: true, queueName: "scheduled", jobId: "j1", extra: { $ne: 1 } });

        expect(res).toEqual({
            result: { action: "retry", queueName: "scheduled", jobId: "j1", ok: true },
            message: 'Retrying job j1 on "scheduled"',
        });
        expect(m.retryJob).toHaveBeenCalledWith("scheduled", "j1");
    });

    it("remove passes the string jobId", async () => {
        const res = await call("remove", { confirm: true, queueName: "notifications", jobId: "j2" });

        expect(res).toEqual({
            result: { action: "remove", queueName: "notifications", jobId: "j2", ok: true },
            message: 'Removed job j2 from "notifications"',
        });
        expect(m.removeJob).toHaveBeenCalledWith("notifications", "j2");
    });
});
