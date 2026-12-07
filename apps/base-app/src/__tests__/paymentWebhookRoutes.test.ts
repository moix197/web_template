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
    parsePaymentReference: vi.fn(),
}));

// Plain next-server apiHandler: same result → HTTP mapping, without the app
// middleware stack (auth / rate limit / observability).
vi.mock("@/lib/customApiHandler", async () => {
    // Import the handler module directly: the next-server barrel drags in
    // role helpers that need app-only aliases.
    const { apiHandler } = await import("@moix197/next-server/src/api/handlers/handler");
    return { customApiHandler: (handlers: any) => apiHandler(handlers) };
});
// The `@moix197/helpers` barrel pulls roleHelpers → `@moix197/auth/config`,
// which the test alias cannot resolve. i18n only needs the `utils` surface.
vi.mock("@moix197/helpers", async () => ({
    ...(await import("@moix197/helpers/src/utils")),
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({ secureBroadcast: vi.fn() }));
vi.mock("@moix197/observability/server", () => ({
    logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
    sanitizeWebhookPayload: (body: unknown) => body,
}));
vi.mock("@moix197/db/server", () => db);
vi.mock("@moix197/payments/server", () => ({
    ...payments,
    providerRegistry: {
        list: () => ["paypal", "mercadopago"],
        resolve: () => () => provider,
    },
}));

import { POST } from "../app/api/webhooks/[provider]/route";

const post = (providerName: string, body: unknown = { type: "payment", data: { id: "123" } }) =>
    POST(
        new Request(`http://localhost/api/webhooks/${providerName}`, {
            method: "POST",
            body: JSON.stringify(body),
        }),
    );

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SYSTEM_TENANT_ID", "64b000000000000000000001");
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.getDataFromDb.mockResolvedValue([{ credentials: {}, mode: "sandbox" }]);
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
});
