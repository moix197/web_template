/**
 * Integration test: MercadoPago webhook signature gate (Phase 4).
 *
 * Reproduces the exact verify → reject → dispatch flow of the dynamic
 * `apps/base-app/src/app/api/webhooks/[provider]/route.ts` handler, but wired
 * against an in-memory MongoDB (the same harness the other payment integration
 * tests use). Testing the real Next.js route file directly is not feasible from
 * this package — it imports `@/` app-path aliases and the heavy
 * `customApiHandler`. The local `handleMercadoPagoWebhook` below mirrors the
 * route's security-critical sequence faithfully:
 *
 *   1. resolve provider from `providerRegistry`
 *   2. fetch the connected MercadoPago merchant account (real DB lookup)
 *   3. `verifyWebhookSignature(headers, body)` — REJECT with {status:"error"}
 *   4. on success → `parseWebhookEvent` → `dispatchWebhookEvent`
 *
 * Proves:
 *   - a FORGED `x-signature` is rejected with `{ status: "error" }`;
 *   - a VALID signature (built with the seeded secret) is NOT rejected and
 *     is accepted for processing (returns `ignored`, since Phase 4 stubs
 *     parsing).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose, { Schema, Types } from "mongoose";
import crypto from "crypto";
import {
    getDataFromDb,
    addItemToDb,
    updateItemFromDb,
} from "@moix197/db/server";
import {
    encryptCredentials,
    decryptCredentials,
    isEncrypted,
    ConnectionStatusValues,
} from "@moix197/helpers";
// Import via RELATIVE paths (not the `@moix197/payments/server` barrel) to
// avoid pulling in `subscriptionLifecycle.ts`, whose runtime dynamic import of
// `@moix197/server-helpers/recipientHelpers` cannot be resolved by vite during
// the integration build. Importing `register` for its side-effect registers the
// PayPal + MercadoPago factories on the singleton registry.
import { providerRegistry } from "../../registry";
import "../../providers/register";
import {
    dispatchWebhookEvent,
    type WebhookDispatchResult,
} from "../../helpers/webhookDispatcher";
import { useIntegrationDb } from "./setup";
import { isRecord } from "../../documents";
import { paymentModels, TenantModel, WebhookEventModel } from "./models";

useIntegrationDb();

// Self-contained system-tenant id (the integration vitest config does not load
// .env, so do not depend on process.env.SYSTEM_TENANT_ID here).
const SYSTEM_TENANT_ID = "697c1e5fd8397dab11aac602";
const WEBHOOK_SECRET = "integration_mp_webhook_secret_xyz";

// Encryption keys for the merchant-account model hooks (set in .env.local; set
// a deterministic fallback here so the test is self-contained).
process.env.PAYMENT_ENCRYPTION_KEY =
    process.env.PAYMENT_ENCRYPTION_KEY || "test-secret-key";
process.env.PAYMENT_ENCRYPTION_SALT =
    process.env.PAYMENT_ENCRYPTION_SALT || "random-salt-value";

// ==================== Inline MerchantAccount model ====================
// Mirrors apps/base-app/src/data/models/MerchantAccounts.model.ts, including
// the at-rest encryption hooks, so `credentials.mp_webhook_secret` round-trips
// exactly as in production (encrypted on save, decrypted on find).

const MerchantAccountSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, ref: "Tenant", required: true, index: true },
        provider: {
            type: String,
            enum: ["mercadopago", "paypal"],
            required: true,
            index: true,
        },
        mode: { type: String, enum: ["live", "sandbox"], default: "sandbox" },
        credentials: { type: Schema.Types.Mixed, default: {} },
        status: { type: String, enum: ConnectionStatusValues, default: "disconnected" },
        meta: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true, minimize: false }
);
MerchantAccountSchema.index({ tenantId: 1, provider: 1 }, { unique: true });

MerchantAccountSchema.pre("save", function (next) {
    const doc = this;
    if (
        doc.credentials &&
        Object.keys(doc.credentials).length > 0 &&
        !isEncrypted(doc.credentials)
    ) {
        doc.credentials = encryptCredentials(
            doc.credentials,
            process.env.PAYMENT_ENCRYPTION_KEY!,
            process.env.PAYMENT_ENCRYPTION_SALT!,
            doc.tenantId.toString()
        );
    }
    next();
});

MerchantAccountSchema.post(["find", "findOne"], function (docs: unknown) {
    const decrypt = (doc: unknown) => {
        if (isRecord(doc) && typeof doc.credentials === "string" && isEncrypted(doc.credentials)) {
            doc.credentials = decryptCredentials(
                doc.credentials,
                process.env.PAYMENT_ENCRYPTION_KEY!,
                process.env.PAYMENT_ENCRYPTION_SALT!,
                String(doc.tenantId)
            );
        }
    };
    if (Array.isArray(docs)) docs.forEach(decrypt);
    else if (docs) decrypt(docs);
});

const MerchantAccountModel =
    mongoose.models.MerchantAccount ||
    mongoose.model("MerchantAccount", MerchantAccountSchema);

const models = {
    ...paymentModels,
    merchantAccounts: MerchantAccountModel,
};

// ==================== Route-equivalent handler ====================

// DRIFT GUARD: this mirrors the security-critical sequence in the real route
// `apps/base-app/src/app/api/webhooks/[provider]/route.ts`. The ordering that
// matters — resolve provider → fetch connected account → verifyWebhookSignature
// → reject on failure → parseWebhookEvent → dispatchWebhookEvent — MUST stay in
// lockstep with that route. If you reorder the route (e.g. move dispatch before
// verify), update this handler too or the test gives false confidence.
async function handleMercadoPagoWebhook(
    headers: Record<string, string>,
    body: unknown
): Promise<WebhookDispatchResult> {
    const providerName = "mercadopago";

    if (!providerRegistry.list().includes(providerName)) {
        return { status: "error", message: "Unsupported payment provider" };
    }

    const merchantAccounts = await getDataFromDb({
        category: "merchantAccounts",
        data: {
            tenantId: SYSTEM_TENANT_ID,
            provider: providerName,
            status: "connected",
        },
        models,
    });

    if (!merchantAccounts || merchantAccounts.length === 0) {
        return { status: "error", message: "Payment provider not configured" };
    }

    const provider = providerRegistry.resolve(providerName)({
        merchantAccount: merchantAccounts[0],
        tenantId: SYSTEM_TENANT_ID!,
    });

    // SECURITY: verify signature BEFORE processing. Reject on failure.
    const isValid = await provider.verifyWebhookSignature(headers, body);
    if (!isValid) {
        return { status: "error", message: "Invalid webhook signature" };
    }

    const canonicalEvent = await provider.parseWebhookEvent(headers, body, {
        systemTenantId: SYSTEM_TENANT_ID!,
        models,
        getDataFromDb,
    });

    return dispatchWebhookEvent(
        canonicalEvent,
        {
            getDataFromDb,
            addItemToDb,
            updateItemFromDb,
            secureBroadcast: vi.fn(),
            models,
        },
        providerName
    );
}

// ==================== Fixtures ====================

function buildSignedHeaders(opts: {
    dataId: string;
    requestId: string;
    ts: string;
    secret: string;
}): Record<string, string> {
    const manifest = `id:${opts.dataId};request-id:${opts.requestId};ts:${opts.ts};`;
    const v1 = crypto
        .createHmac("sha256", opts.secret)
        .update(manifest)
        .digest("hex");
    return {
        "x-request-id": opts.requestId,
        "x-signature": `ts=${opts.ts},v1=${v1}`,
    };
}

async function seedSystemMercadoPagoAccount() {
    const tenantId = new mongoose.Types.ObjectId(SYSTEM_TENANT_ID);
    await TenantModel.create({
        _id: tenantId,
        name: "System Tenant",
        slug: `system-${tenantId.toString().slice(-8)}`,
        industry: "system",
        plan: "platform",
        status: "active",
    });
    await MerchantAccountModel.create({
        tenantId,
        provider: "mercadopago",
        mode: "sandbox",
        status: "connected",
        credentials: {
            mp_user_id: "123",
            mp_access_token: "APP_USR-test",
            mp_webhook_secret: WEBHOOK_SECRET,
        },
    });
}

// ==================== Tests ====================

describe("MercadoPago webhook signature gate (route-equivalent)", () => {
    beforeEach(async () => {
        await seedSystemMercadoPagoAccount();
    });

    it("rejects a forged x-signature with { status: 'error' }", async () => {
        const dataId = "555000111";
        const body = { type: "payment", data: { id: dataId } };
        // Forged: signed with the WRONG secret.
        const headers = buildSignedHeaders({
            dataId,
            requestId: "req-forged-1",
            ts: String(Math.floor(Date.now() / 1000)),
            secret: "attacker-secret",
        });

        const result = await handleMercadoPagoWebhook(headers, body);
        expect(result.status).toBe("error");
        expect(result.message).toBe("Invalid webhook signature");

        // No WebhookEvent dedup record should have been written for a rejected
        // (unverified) webhook.
        const events = await WebhookEventModel.find({});
        expect(events).toHaveLength(0);
    });

    it("accepts a validly-signed webhook (NOT error; ignored since parsing is stubbed)", async () => {
        const dataId = "555000222";
        // Use "merchant_order" — a real MP event type that maps to "ignored"
        // without triggering any SDK API GET call (no Payment.get / PreApproval.get).
        // "payment" is now handled (calls Payment.get) so it cannot be used here
        // without a real MP API or a mock.
        const body = { type: "merchant_order", data: { id: dataId } };
        const headers = buildSignedHeaders({
            dataId,
            requestId: "req-valid-1",
            ts: String(Math.floor(Date.now() / 1000)),
            secret: WEBHOOK_SECRET,
        });

        const result = await handleMercadoPagoWebhook(headers, body);
        expect(result.status).not.toBe("error");
        expect(result.status).toBe("ignored");

        // A verified event reaches the dispatcher and is deduped/recorded.
        const events = await WebhookEventModel.find({});
        expect(events).toHaveLength(1);
        expect(events[0].provider).toBe("mercadopago");
        expect(events[0].providerEventId).toBe(dataId);
    });
});
