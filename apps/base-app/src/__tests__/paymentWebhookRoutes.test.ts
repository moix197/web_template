import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// HTTP status contract of the provider-agnostic webhook route. Providers only
// retry on non-2xx, so: invalid signature → 401 (never processed), processing
// failure → 5xx (retried), unknown provider → 404.

const db = vi.hoisted(() => ({
    getDataFromDb: vi.fn(),
    addItemToDb: vi.fn(),
    updateItemFromDb: vi.fn(),
    deleteItemFromDb: vi.fn(),
}));
const provider = vi.hoisted(() => ({
    verifyWebhookSignature: vi.fn(),
    parseWebhookEvent: vi.fn(),
}));
const payments = vi.hoisted(() => ({
    dispatchWebhookEvent: vi.fn(),
}));
const factory = vi.hoisted(() => vi.fn());

// Plain next-server apiHandler: same result → HTTP mapping, without the app
// middleware stack (auth / rate limit / observability).
vi.mock("@/lib/customApiHandler", async () => {
    // Import the handler module directly: the next-server barrel drags in
    // role helpers that need app-only aliases.
    const { apiHandler } = await import("@moix197/next-server/src/api/handlers/handler");
    return {
        customApiHandler: (handlers: Parameters<typeof apiHandler>[0]) => apiHandler(handlers),
    };
});
// The `@moix197/helpers` barrel pulls roleHelpers → `@moix197/auth/config`,
// which the test alias cannot resolve. i18n only needs the `utils` surface.
vi.mock("@moix197/helpers", async () => ({
    ...(await import("@moix197/helpers/src/utils")),
    ...(await import("@moix197/helpers/src/objectId")),
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
const isBillingEnabledForIndustry = vi.hoisted(() => vi.fn(() => true));
vi.mock("@/lib/tenantFeatureCheck", () => ({ isBillingEnabledForIndustry }));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/observability/server", () => ({
    logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
    sanitizeWebhookPayload: (body: unknown) => body,
}));
vi.mock("@moix197/db/server", () => db);
vi.mock("@moix197/payments/server", async () => ({
    ...payments,
    // Real account selection / authority: they decide who verifies.
    ...(await import("@moix197/payments/src/helpers/webhookAuthority")),
    WEBHOOK_RETRY_WINDOW_MS: 6 * 60 * 60 * 1000,
    providerRegistry: {
        list: () => ["paypal", "mercadopago"],
        resolve: () => (deps: unknown) => {
            factory(deps);
            return provider;
        },
    },
}));

import { POST } from "../app/api/webhooks/[provider]/route";

const SYSTEM_TENANT_ID = "64b000000000000000000001";
const TENANT_A = "64b0000000000000000000a1";
const TENANT_A_ACCOUNT = "64b0000000000000000000f2";

const post = (providerName: string, body: unknown = { type: "payment", data: { id: "123" } }, query = "") =>
    POST(
        new Request(`http://localhost/api/webhooks/${providerName}${query}`, {
            method: "POST",
            body: JSON.stringify(body),
        }),
    );

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SYSTEM_TENANT_ID", SYSTEM_TENANT_ID);
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.getDataFromDb.mockResolvedValue([{ _id: "64b0000000000000000000f1", tenantId: SYSTEM_TENANT_ID, credentials: {}, mode: "sandbox" }]);
    provider.verifyWebhookSignature.mockResolvedValue(true);
    provider.parseWebhookEvent.mockResolvedValue({ type: "ignored", tenantId: "t", providerEventId: "123", raw: {} });
    payments.dispatchWebhookEvent.mockResolvedValue({ status: "processed" });
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("POST /api/webhooks/[provider]", () => {
    it("returns 404 for an unregistered provider without DB work", async () => {
        const res = await post("stripe");

        expect(res.status).toBe(404);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects an oversized body with 413 before signature verification or DB work", async () => {
        const huge = new Uint8Array(1024 * 1024 + 1).fill(0x20);
        const res = await POST(
            new Request("http://localhost/api/webhooks/paypal", { method: "POST", body: huge }),
        );

        expect(res.status).toBe(413);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
        expect(provider.verifyWebhookSignature).not.toHaveBeenCalled();
    });

    it("answers 400 to a body that is not JSON, without DB work", async () => {
        const res = await POST(new Request("http://localhost/api/webhooks/paypal", { method: "POST", body: "{not json" }));

        expect(res.status).toBe(400);
        expect(db.getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects an invalid signature with 401 and never parses or dispatches", async () => {
        provider.verifyWebhookSignature.mockResolvedValue(false);

        const res = await post("mercadopago");

        expect(res.status).toBe(401);
        expect(await res.json()).toEqual(
            expect.objectContaining({ err: true, message: "Invalid webhook signature" }),
        );
        expect(provider.parseWebhookEvent).not.toHaveBeenCalled();
        expect(payments.dispatchWebhookEvent).not.toHaveBeenCalled();
    });

    it("returns 5xx when processing fails so the provider retries", async () => {
        payments.dispatchWebhookEvent.mockRejectedValue(new Error("Subscription not found"));

        const res = await post("paypal", { id: "WH-1", event_type: "BILLING.SUBSCRIPTION.ACTIVATED", resource: {} });

        expect(res.status).toBeGreaterThanOrEqual(500);
        expect((await res.json()).err).toBe(true);
    });

    it("wires deleteItemFromDb into the dispatcher so a failed event's dedup claim is released", async () => {
        const res = await post("mercadopago");

        expect(res.status).toBe(200);
        expect(payments.dispatchWebhookEvent).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ deleteItemFromDb: db.deleteItemFromDb }),
            "mercadopago",
        );
    });

    it("wires the billing-off industry check into the dispatcher", async () => {
        await post("mercadopago");

        expect(payments.dispatchWebhookEvent).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ isBillingEnabledForIndustry }),
            "mercadopago",
        );
    });

    it("never lets the body's custom_id pick the verifying account", async () => {
        await post("paypal", {
            id: "WH-2",
            event_type: "PAYMENT.CAPTURE.COMPLETED",
            resource: { custom_id: `${TENANT_A}:64b0000000000000000000c1` },
        });

        expect(db.getDataFromDb).toHaveBeenCalledTimes(1);
        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "merchantAccounts",
                data: { tenantId: SYSTEM_TENANT_ID, provider: "paypal", status: "connected" },
            }),
        );
        expect(factory).toHaveBeenCalledWith(expect.objectContaining({ tenantId: SYSTEM_TENANT_ID }));
    });

    it("verifies a MercadoPago event with the ?account merchant account and binds the dispatch to its owner", async () => {
        vi.stubEnv("PAYMENT_WEBHOOK_RETRY_WINDOW_HOURS", "2");
        const tenantAccount = { _id: TENANT_A_ACCOUNT, tenantId: TENANT_A, provider: "mercadopago", credentials: {} };
        db.getDataFromDb.mockResolvedValue([tenantAccount]);

        const res = await post("mercadopago", undefined, `?account=${TENANT_A_ACCOUNT}`);

        expect(res.status).toBe(200);
        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({ data: { _id: TENANT_A_ACCOUNT, provider: "mercadopago", status: "connected" } }),
        );
        expect(factory).toHaveBeenCalledWith({ merchantAccount: tenantAccount, tenantId: TENANT_A });
        const deps = payments.dispatchWebhookEvent.mock.calls[0]![1];
        expect(deps.authority).toEqual(expect.objectContaining({ merchantAccountId: TENANT_A_ACCOUNT, ownerTenantId: TENANT_A }));
        expect(await deps.authority.canAffectTenant(SYSTEM_TENANT_ID)).toBe(false);
        expect(deps.retryWindowMs).toBe(2 * 60 * 60 * 1000);
    });

    it.each(["not-an-id", "64b0000000000000000000ff"])("answers 404 for an unusable ?account=%s without verifying", async (account) => {
        db.getDataFromDb.mockResolvedValue([]);

        const res = await post("mercadopago", undefined, `?account=${account}`);

        expect(res.status).toBe(404);
        expect(provider.verifyWebhookSignature).not.toHaveBeenCalled();
        expect(payments.dispatchWebhookEvent).not.toHaveBeenCalled();
    });
});
