import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
    PayPalProvider,
    hasPlausiblePayPalTransmission,
    PAYPAL_WEBHOOK_MAX_AGE_MS,
    PAYPAL_FETCH_TIMEOUT_MS,
} from "../providers/paypal";

const NOW = Date.parse("2026-12-07T12:00:00Z");

const makeHeaders = (overrides: Record<string, string | undefined> = {}) => ({
    "paypal-auth-algo": "SHA256withRSA",
    "paypal-cert-url": "https://api-m.sandbox.paypal.com/v1/notifications/certs/CERT-1",
    "paypal-transmission-id": "tx-1",
    "paypal-transmission-sig": "sig",
    "paypal-transmission-time": new Date(NOW - 60_000).toISOString(),
    ...overrides,
});

describe("hasPlausiblePayPalTransmission", () => {
    it("accepts a fresh transmission with a PayPal cert URL", () => {
        expect(hasPlausiblePayPalTransmission(makeHeaders(), NOW)).toBe(true);
    });

    it.each([
        "paypal-auth-algo",
        "paypal-cert-url",
        "paypal-transmission-id",
        "paypal-transmission-sig",
        "paypal-transmission-time",
    ])("rejects a missing %s header", (h) => {
        expect(hasPlausiblePayPalTransmission(makeHeaders({ [h]: undefined }), NOW)).toBe(false);
    });

    it.each([
        "http://api-m.paypal.com/certs/x",
        "https://paypal.com.evil.test/certs/x",
        "https://evilpaypal.com/certs/x",
        "not a url",
    ])("rejects a foreign/insecure cert URL %s", (url) => {
        expect(
            hasPlausiblePayPalTransmission(makeHeaders({ "paypal-cert-url": url }), NOW)
        ).toBe(false);
    });

    it("rejects a transmission older than the retry window (replay)", () => {
        const stale = new Date(NOW - PAYPAL_WEBHOOK_MAX_AGE_MS - 60_000).toISOString();
        expect(
            hasPlausiblePayPalTransmission(makeHeaders({ "paypal-transmission-time": stale }), NOW)
        ).toBe(false);
    });
});

describe("PayPalProvider.verifyWebhookSignature — pre-validation", () => {
    const provider = new PayPalProvider(
        { pp_client_id: "id", pp_client_secret: "secret" },
        "tenant",
        "sandbox"
    );
    let fetchSpy: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.stubEnv("PAYPAL_WEBHOOK_ID", "WH-ID");
        vi.spyOn(console, "error").mockImplementation(() => {});
        fetchSpy = vi.fn();
        vi.stubGlobal("fetch", fetchSpy);
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("rejects junk without any outbound call (no OAuth, no verify)", async () => {
        const ok = await provider.verifyWebhookSignature({}, { id: "WH-1" });

        expect(ok).toBe(false);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("calls PayPal verify (with a timeout signal) for a plausible transmission", async () => {
        fetchSpy
            .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: "tok" }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ verification_status: "SUCCESS" }) });
        const headers = makeHeaders({ "paypal-transmission-time": new Date().toISOString() });

        const ok = await provider.verifyWebhookSignature(headers, { id: "WH-1" });

        expect(ok).toBe(true);
        expect(fetchSpy).toHaveBeenCalledTimes(2);
        for (const [, init] of fetchSpy.mock.calls) {
            expect(init.signal).toBeInstanceOf(AbortSignal);
        }
        expect(PAYPAL_FETCH_TIMEOUT_MS).toBeGreaterThan(0);
    });
});
