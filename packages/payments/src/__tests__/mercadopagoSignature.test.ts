import { describe, it, expect } from "vitest";
import crypto from "crypto";
import {
    verifyMercadoPagoSignature,
    findMercadoPagoAccountBySignature,
    parseMercadoPagoSignatureHeader,
    buildMercadoPagoSignatureManifest,
    buildMercadoPagoNotificationUrl,
    MERCADOPAGO_SIGNATURE_MAX_AGE_MS,
} from "../helpers/mercadopagoSignature";

const SECRET = "mp-webhook-secret";
const NOW = 1_765_000_000_000; // ms
const TS = String(Math.floor(NOW / 1000));

function sign(secret: string, dataId: string, requestId: string, ts: string) {
    return crypto.createHmac("sha256", secret).update(buildMercadoPagoSignatureManifest(dataId, requestId, ts)).digest("hex");
}

function makeParams(overrides: Partial<{ xSignature: string | null; xRequestId: string | null; dataId: string | null }> = {}) {
    return {
        xSignature: `ts=${TS},v1=${sign(SECRET, "123456", "req-1", TS)}`,
        xRequestId: "req-1",
        dataId: "123456",
        ...overrides,
    };
}

function makeMerchantAccount(overrides: Record<string, unknown> = {}) {
    return {
        _id: "acct1",
        tenantId: "tenant1",
        provider: "mercadopago",
        status: "connected",
        credentials: { access_token: "tok", mp_webhook_secret: SECRET },
        ...overrides,
    };
}

describe("parseMercadoPagoSignatureHeader", () => {
    it("parses ts and v1 regardless of order/whitespace", () => {
        const v1 = "a".repeat(64);
        expect(parseMercadoPagoSignatureHeader(`v1=${v1}, ts=123`)).toEqual({ ts: "123", v1 });
    });

    it("returns null for missing or malformed parts", () => {
        expect(parseMercadoPagoSignatureHeader(null)).toBeNull();
        expect(parseMercadoPagoSignatureHeader("ts=123")).toBeNull();
        expect(parseMercadoPagoSignatureHeader(`ts=abc,v1=${"a".repeat(64)}`)).toBeNull();
        expect(parseMercadoPagoSignatureHeader("ts=123,v1=nothex")).toBeNull();
    });
});

describe("verifyMercadoPagoSignature", () => {
    it("accepts a valid signature", () => {
        expect(verifyMercadoPagoSignature({ ...makeParams(), secret: SECRET }, { now: NOW })).toBe(true);
    });

    it("lowercases alphanumeric data.id in the manifest", () => {
        const xSignature = `ts=${TS},v1=${sign(SECRET, "abc123", "req-1", TS)}`;
        expect(
            verifyMercadoPagoSignature({ ...makeParams({ xSignature, dataId: "ABC123" }), secret: SECRET }, { now: NOW })
        ).toBe(true);
    });

    it("accepts a millisecond ts", () => {
        const tsMs = String(NOW);
        const xSignature = `ts=${tsMs},v1=${sign(SECRET, "123456", "req-1", tsMs)}`;
        expect(verifyMercadoPagoSignature({ ...makeParams({ xSignature }), secret: SECRET }, { now: NOW })).toBe(true);
    });

    it("rejects a signature made with another secret", () => {
        expect(verifyMercadoPagoSignature({ ...makeParams(), secret: "other" }, { now: NOW })).toBe(false);
    });

    it("rejects when the signature header is missing", () => {
        expect(verifyMercadoPagoSignature({ ...makeParams({ xSignature: null }), secret: SECRET }, { now: NOW })).toBe(false);
    });

    it("rejects when x-request-id is missing", () => {
        expect(verifyMercadoPagoSignature({ ...makeParams({ xRequestId: null }), secret: SECRET }, { now: NOW })).toBe(false);
    });

    it("rejects when data.id is missing or differs from the signed one", () => {
        expect(verifyMercadoPagoSignature({ ...makeParams({ dataId: null }), secret: SECRET }, { now: NOW })).toBe(false);
        expect(verifyMercadoPagoSignature({ ...makeParams({ dataId: "999" }), secret: SECRET }, { now: NOW })).toBe(false);
    });

    it("rejects when no secret is configured", () => {
        expect(verifyMercadoPagoSignature({ ...makeParams(), secret: null }, { now: NOW })).toBe(false);
        expect(verifyMercadoPagoSignature({ ...makeParams(), secret: "" }, { now: NOW })).toBe(false);
    });

    it("accepts a retry that reuses a ts from hours ago (within 72h)", () => {
        expect(verifyMercadoPagoSignature({ ...makeParams(), secret: SECRET }, { now: NOW + 48 * 60 * 60 * 1000 })).toBe(true);
    });

    it("rejects a stale ts (> 72 hours old)", () => {
        expect(verifyMercadoPagoSignature({ ...makeParams(), secret: SECRET }, { now: NOW + MERCADOPAGO_SIGNATURE_MAX_AGE_MS + 1000 })).toBe(false);
    });

    it("honors a custom maxAgeMs", () => {
        expect(verifyMercadoPagoSignature({ ...makeParams(), secret: SECRET }, { now: NOW + 6 * 60 * 1000, maxAgeMs: 5 * 60 * 1000 })).toBe(false);
    });

    it("rejects a ts too far in the future", () => {
        expect(verifyMercadoPagoSignature({ ...makeParams(), secret: SECRET }, { now: NOW - MERCADOPAGO_SIGNATURE_MAX_AGE_MS - 1000 })).toBe(false);
    });
});

describe("findMercadoPagoAccountBySignature", () => {
    it("returns the account whose secret validates the signature", () => {
        const other = makeMerchantAccount({ _id: "acct0", credentials: { mp_webhook_secret: "nope" } });
        const match = makeMerchantAccount();
        expect(findMercadoPagoAccountBySignature([other, match], makeParams(), { now: NOW })).toBe(match);
    });

    it("falls back to the top-level webhookSecret field", () => {
        const account = makeMerchantAccount({ credentials: {}, webhookSecret: SECRET });
        expect(findMercadoPagoAccountBySignature([account], makeParams(), { now: NOW })).toBe(account);
    });

    it("returns null when no account has a matching secret", () => {
        const accounts = [makeMerchantAccount({ credentials: { mp_webhook_secret: "x" } }), makeMerchantAccount({ credentials: {} })];
        expect(findMercadoPagoAccountBySignature(accounts, makeParams(), { now: NOW })).toBeNull();
    });

    it("returns null for an empty account list", () => {
        expect(findMercadoPagoAccountBySignature(null, makeParams(), { now: NOW })).toBeNull();
    });
});

describe("buildMercadoPagoNotificationUrl", () => {
    it("appends the tenantId and webhook-only source_news params", () => {
        expect(buildMercadoPagoNotificationUrl("https://app.example.com/api/webhooks/mercadopago", "t1")).toBe(
            "https://app.example.com/api/webhooks/mercadopago?tenantId=t1&source_news=webhooks"
        );
    });

    it("returns undefined when no base URL is configured", () => {
        expect(buildMercadoPagoNotificationUrl(undefined, "t1")).toBeUndefined();
    });
});
