/** handleEmailHook re-checks the hook condition exactly as the engine does. */
import { describe, it, expect, vi, beforeEach } from "vitest";

const sendEmails = vi.hoisted(() => vi.fn());
const resolveRecipients = vi.hoisted(() => vi.fn());

vi.mock("../sendEmails", () => ({ sendEmails }));
vi.mock("@moix197/server-helpers", () => ({ resolveRecipients }));
vi.mock("@moix197/observability/server", () => ({
    logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { handleEmailHook, type EmailHookParams } from "../hooks";

const TENANT_ID = "64b000000000000000000001";

function makeParams(overrides: Partial<EmailHookParams> = {}): EmailHookParams {
    return {
        recipients: { type: "self" },
        email: { subject: "Hi", body: "Body" },
        itemData: { _id: "64b0000000000000000000i1", tenantId: TENANT_ID, status: "accepted", notes: "x" },
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    resolveRecipients.mockResolvedValue(["64b0000000000000000000u1"]);
    sendEmails.mockResolvedValue({ sent: 1, failed: 0, errors: [] });
});

describe("handleEmailHook condition", () => {
    it("sends when an `exists: true` field is present", async () => {
        const result = await handleEmailHook(makeParams({ condition: { path: "notes", exists: true } }));
        expect(sendEmails).toHaveBeenCalledTimes(1);
        expect(result.emailsSent).toBe(1);
    });

    it("skips when an `exists: true` field is empty", async () => {
        await handleEmailHook(makeParams({ condition: { path: "missing", exists: true } }));
        expect(sendEmails).not.toHaveBeenCalled();
    });

    it("sends on `exists: false` when the field is absent", async () => {
        await handleEmailHook(makeParams({ condition: { path: "missing", exists: false } }));
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });

    it("keeps `equals`", async () => {
        await handleEmailHook(makeParams({ condition: { path: "status", equals: "declined" } }));
        expect(sendEmails).not.toHaveBeenCalled();
        await handleEmailHook(makeParams({ condition: { path: "status", equals: "accepted" } }));
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });

    it("falls back to the user context like the engine (userTenant.role)", async () => {
        await handleEmailHook(
            makeParams({ condition: { path: "userTenant.role", equals: "owner" }, user: { userTenant: { role: "owner" } } }),
        );
        expect(sendEmails).toHaveBeenCalledTimes(1);
    });
});
