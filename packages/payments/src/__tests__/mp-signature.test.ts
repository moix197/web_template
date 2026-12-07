/**
 * Unit tests for MercadoPago webhook signature verification (Phase 4).
 *
 * `MercadoPagoProvider.verifyWebhookSignature` performs REAL HMAC-SHA256
 * verification of the `x-signature` header. These tests prove:
 *   - a correctly-signed request is accepted;
 *   - a tampered body is rejected;
 *   - a missing `x-signature` / `x-request-id` is rejected;
 *   - an absent/empty `mp_webhook_secret` returns false WITHOUT throwing
 *     (never silently accepting unsigned webhooks);
 *   - the comparison is timing-safe (`crypto.timingSafeEqual`, not `===`).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import crypto from "crypto";
import {
    MercadoPagoProvider,
    MERCADOPAGO_SIGNATURE_MAX_AGE_MS,
} from "../providers/mercadopago";

const SECRET = "test_mp_webhook_secret_abc123";
const TENANT_ID = "65f000000000000000000001";

/**
 * Build a MercadoPago `x-signature` header value for a given manifest input,
 * mirroring the documented MP algorithm:
 *   manifest = `id:<dataId>;request-id:<requestId>;ts:<ts>;`
 */
function signManifest(opts: {
    dataId: string;
    requestId: string;
    ts: string;
    secret: string;
}): string {
    const manifest = `id:${opts.dataId};request-id:${opts.requestId};ts:${opts.ts};`;
    const v1 = crypto
        .createHmac("sha256", opts.secret)
        .update(manifest)
        .digest("hex");
    return `ts=${opts.ts},v1=${v1}`;
}

function makeProvider(secret?: string): MercadoPagoProvider {
    return new MercadoPagoProvider(
        { mp_access_token: "tok", mp_webhook_secret: secret } as any,
        TENANT_ID,
        "sandbox"
    );
}

/** Current unix time in seconds — signatures outside the replay window are rejected. */
function nowTs(offsetMs = 0): string {
    return String(Math.floor((Date.now() + offsetMs) / 1000));
}

function makeValidRequest(secret = SECRET, ts = nowTs(), dataId = "123456789") {
    const requestId = "req-abc-001";
    const body = { type: "payment", data: { id: dataId } };
    const headers = {
        "x-request-id": requestId,
        "x-signature": signManifest({ dataId, requestId, ts, secret }),
    };
    return { headers, body, dataId, requestId, ts };
}

describe("MercadoPagoProvider.verifyWebhookSignature", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("accepts a correctly-signed webhook", async () => {
        const provider = makeProvider(SECRET);
        const { headers, body } = makeValidRequest();
        await expect(
            provider.verifyWebhookSignature(headers, body)
        ).resolves.toBe(true);
    });

    it("rejects when the body is tampered (data.id changed after signing)", async () => {
        const provider = makeProvider(SECRET);
        const { headers, body } = makeValidRequest();
        const tampered = { ...body, data: { id: "999999999" } };
        await expect(
            provider.verifyWebhookSignature(headers, tampered)
        ).resolves.toBe(false);
    });

    it("rejects when signed with a different secret than configured", async () => {
        const provider = makeProvider(SECRET);
        const { headers, body } = makeValidRequest("attacker_secret");
        await expect(
            provider.verifyWebhookSignature(headers, body)
        ).resolves.toBe(false);
    });

    it("rejects when the x-signature header is missing", async () => {
        const provider = makeProvider(SECRET);
        const { headers, body } = makeValidRequest();
        const { ["x-signature"]: _omit, ...noSig } = headers;
        await expect(
            provider.verifyWebhookSignature(noSig, body)
        ).resolves.toBe(false);
    });

    it("rejects when the x-request-id header is missing", async () => {
        const provider = makeProvider(SECRET);
        const { headers, body } = makeValidRequest();
        const { ["x-request-id"]: _omit, ...noReq } = headers;
        await expect(
            provider.verifyWebhookSignature(noReq, body)
        ).resolves.toBe(false);
    });

    it("rejects when the v1 segment of x-signature is malformed", async () => {
        const provider = makeProvider(SECRET);
        const { headers, body } = makeValidRequest();
        const broken = { ...headers, "x-signature": `ts=${nowTs()},v1=` };
        await expect(
            provider.verifyWebhookSignature(broken, body)
        ).resolves.toBe(false);
    });

    describe("missing/empty secret guard", () => {
        it("returns false (does NOT throw) when mp_webhook_secret is undefined", async () => {
            const provider = makeProvider(undefined);
            const { headers, body } = makeValidRequest();
            let result: boolean | undefined;
            await expect(async () => {
                result = await provider.verifyWebhookSignature(headers, body);
            }).not.toThrow();
            expect(result).toBe(false);
        });

        it("returns false (does NOT throw) when mp_webhook_secret is empty string", async () => {
            const provider = makeProvider("");
            const { headers, body } = makeValidRequest();
            await expect(
                provider.verifyWebhookSignature(headers, body)
            ).resolves.toBe(false);
        });

        it("never reaches HMAC computation when the secret is absent", async () => {
            const provider = makeProvider(undefined);
            // Build the request BEFORE installing the spy so the test's own
            // signing call is not counted — we only want to observe whether
            // verifyWebhookSignature itself computes an HMAC (it must not).
            const { headers, body } = makeValidRequest();
            const hmacSpy = vi.spyOn(crypto, "createHmac");
            await provider.verifyWebhookSignature(headers, body);
            expect(hmacSpy).not.toHaveBeenCalled();
        });
    });

    describe("timestamp replay window", () => {
        it("rejects a correctly-signed webhook whose ts is older than the window", async () => {
            const provider = makeProvider(SECRET);
            const { headers, body } = makeValidRequest(
                SECRET,
                nowTs(-(MERCADOPAGO_SIGNATURE_MAX_AGE_MS + 60_000))
            );
            await expect(
                provider.verifyWebhookSignature(headers, body)
            ).resolves.toBe(false);
        });

        it("rejects a correctly-signed webhook whose ts is too far in the future", async () => {
            const provider = makeProvider(SECRET);
            const { headers, body } = makeValidRequest(
                SECRET,
                nowTs(MERCADOPAGO_SIGNATURE_MAX_AGE_MS + 60_000)
            );
            await expect(
                provider.verifyWebhookSignature(headers, body)
            ).resolves.toBe(false);
        });

        it("accepts a ts within the window (MP retries may reuse the original ts)", async () => {
            const provider = makeProvider(SECRET);
            const { headers, body } = makeValidRequest(SECRET, nowTs(-24 * 60 * 60 * 1000));
            await expect(
                provider.verifyWebhookSignature(headers, body)
            ).resolves.toBe(true);
        });

        it("accepts a millisecond ts", async () => {
            const provider = makeProvider(SECRET);
            const { headers, body } = makeValidRequest(SECRET, String(Date.now()));
            await expect(
                provider.verifyWebhookSignature(headers, body)
            ).resolves.toBe(true);
        });

        it("rejects a non-numeric ts", async () => {
            const provider = makeProvider(SECRET);
            const { headers, body } = makeValidRequest(SECRET, "not-a-ts");
            await expect(
                provider.verifyWebhookSignature(headers, body)
            ).resolves.toBe(false);
        });
    });

    it("signs alphanumeric data.id in lowercase (MP manifest rule)", async () => {
        const provider = makeProvider(SECRET);
        // MP signs the lowercased id; the body may carry it uppercased.
        const { headers } = makeValidRequest(SECRET, nowTs(), "2c938084abc");
        const body = { type: "subscription_preapproval", data: { id: "2C938084ABC" } };
        await expect(
            provider.verifyWebhookSignature(headers, body)
        ).resolves.toBe(true);
    });

    it("uses crypto.timingSafeEqual for comparison (not string ===)", async () => {
        const provider = makeProvider(SECRET);
        const safeEqualSpy = vi.spyOn(crypto, "timingSafeEqual");
        const { headers, body } = makeValidRequest();
        await provider.verifyWebhookSignature(headers, body);
        expect(safeEqualSpy).toHaveBeenCalledTimes(1);
        // Both arguments must be Buffers (hex-decoded), proving constant-time
        // comparison of raw bytes rather than a string equality check.
        const [argA, argB] = safeEqualSpy.mock.calls[0];
        expect(Buffer.isBuffer(argA)).toBe(true);
        expect(Buffer.isBuffer(argB)).toBe(true);
    });
});
