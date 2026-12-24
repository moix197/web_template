/**
 * MercadoPago SDK 3 adaptation: client options and typed errors.
 *
 * SDK 3 raised the request defaults (timeout 10s → 60s, retries 2 → 3, plus
 * retry on 429). The provider pins the SDK 2 values so webhook processing and
 * checkout keep today's latency budget. SDK 3 also throws typed
 * `MercadoPagoError` subclasses instead of plain response bodies; the provider
 * must keep its existing error messages. No network: the SDK clients are mocked,
 * only the real error classes are used.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MPAuthenticationError, MPNotFoundError, MPServerError } from "mercadopago";
import { MercadoPagoProvider } from "../providers/mercadopago";

const { configCalls, mockPreApprovalGet, mockPaymentGet, mockUserGet } = vi.hoisted(() => ({
    configCalls: [] as unknown[],
    mockPreApprovalGet: vi.fn(),
    mockPaymentGet: vi.fn(),
    mockUserGet: vi.fn(),
}));

vi.mock("mercadopago", async (importOriginal) => {
    const actual = await importOriginal<typeof import("mercadopago")>();
    class MockMercadoPagoConfig {
        constructor(config: unknown) {
            configCalls.push(config);
        }
    }
    class MockPreApproval {
        get = mockPreApprovalGet;
    }
    class MockPayment {
        get = mockPaymentGet;
    }
    class MockUser {
        get = mockUserGet;
    }
    return {
        ...actual,
        MercadoPagoConfig: MockMercadoPagoConfig,
        PreApproval: MockPreApproval,
        Payment: MockPayment,
        User: MockUser,
    };
});


const SYSTEM_TENANT_ID = "697c1e5fd8397dab11aac601";
const PREAPPROVAL_ID = "2c938084726fca480172750000000001";

const SDK2_REQUEST_OPTIONS = { timeout: 10_000, maxRetries: 2, retryOn: [500, 502, 503, 504] };

function makeProvider(): MercadoPagoProvider {
    return new MercadoPagoProvider(
        { mp_access_token: "APP_USR-test-token", mp_webhook_secret: "test-secret" },
        SYSTEM_TENANT_ID,
        "sandbox"
    );
}

function makeDeps() {
    return { systemTenantId: SYSTEM_TENANT_ID, models: {}, getDataFromDb: vi.fn() };
}

const preApprovalBody = { type: "subscription_preapproval", data: { id: PREAPPROVAL_ID } };

beforeEach(() => {
    vi.clearAllMocks();
    configCalls.length = 0;
});

describe("MercadoPago client options (SDK 2 request budget)", () => {
    it("API calls build the client with the SDK 2 timeout and retry policy", async () => {
        mockPreApprovalGet.mockResolvedValueOnce({ id: PREAPPROVAL_ID, status: "authorized" });

        await makeProvider().parseWebhookEvent({}, preApprovalBody, makeDeps());

        expect(configCalls).toEqual([
            { accessToken: "APP_USR-test-token", options: SDK2_REQUEST_OPTIONS },
        ]);
    });

    it("credential validation builds the client with the same policy", async () => {
        mockUserGet.mockResolvedValueOnce({ id: 1 });

        await expect(
            MercadoPagoProvider.validateCredentials({
                mp_access_token: "APP_USR-test-token",
                mp_webhook_secret: "s",
            })
        ).resolves.toEqual({ ok: true });

        expect(configCalls).toEqual([
            { accessToken: "APP_USR-test-token", options: SDK2_REQUEST_OPTIONS },
        ]);
    });
});

describe("MercadoPago typed SDK errors keep the existing messages", () => {
    it("PreApproval GET failure (MPNotFoundError) keeps the provider message", async () => {
        mockPreApprovalGet.mockRejectedValueOnce(
            new MPNotFoundError({ status: 404, message: "preapproval not found" })
        );

        await expect(
            makeProvider().parseWebhookEvent({}, preApprovalBody, makeDeps())
        ).rejects.toThrow(`MercadoPago: failed to GET PreApproval ${PREAPPROVAL_ID}: preapproval not found`);
    });

    it("Payment GET failure (MPServerError) keeps the provider message", async () => {
        mockPaymentGet.mockRejectedValueOnce(new MPServerError({ status: 500, message: "internal_error" }));

        await expect(
            makeProvider().parseWebhookEvent(
                {},
                { type: "subscription_authorized_payment", data: { id: "123" } },
                makeDeps()
            )
        ).rejects.toThrow("MercadoPago: failed to GET Payment 123: internal_error");
    });

    it("credential validation returns the typed error's message", async () => {
        mockUserGet.mockRejectedValueOnce(
            new MPAuthenticationError({ status: 401, message: "invalid access token" })
        );

        await expect(
            MercadoPagoProvider.validateCredentials({
                mp_access_token: "bad",
                mp_webhook_secret: "s",
            })
        ).resolves.toEqual({ ok: false, error: "invalid access token" });
    });
});
