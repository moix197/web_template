import { requireSystemTenantId } from "@/lib/systemTenant";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { NextResponse } from "next/server";
import {
    getDataFromDb,
    addItemToDb,
    updateItemFromDb,
    deleteItemFromDb,
} from "@moix197/db/server";
import {
    providerRegistry,
    dispatchWebhookEvent,
    resolveWebhookMerchantAccount,
    buildWebhookAuthority,
    WEBHOOK_RETRY_WINDOW_MS,
} from "@moix197/payments/server";
import type { PaymentProvider, WebhookDispatchResult } from "@moix197/payments/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { sendEmails } from "@moix197/mailer/server";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import type { PaymentStatus } from "@moix197/helpers";
import { logger, sanitizeWebhookPayload } from "@moix197/observability/server";
import { readWebhookBody } from "@/lib/boundedRequestBody";
import { isBillingEnabledForIndustry } from "@/lib/tenantFeatureCheck";

/** A provider exposing its native status mapping (PayPal, MercadoPago). */
type StatusMappingProvider = PaymentProvider & {
    mapPaymentStatus: (status: string) => PaymentStatus;
};

/** Whether the provider has a (truthy) `mapPaymentStatus`, outside the connector contract. */
function hasMapPaymentStatus(provider: PaymentProvider): provider is StatusMappingProvider {
    return Boolean(readProperty(provider, "mapPaymentStatus"));
}

function parseWebhookJson(rawBody: string): unknown {
    try {
        return JSON.parse(rawBody);
    } catch {
        return NextResponse.json({ err: true, status: "error", message: "The body is not JSON" }, { status: 400 });
    }
}

/**
 * Dynamic, provider-agnostic webhook route.
 *
 * Flow: resolve provider from the `[provider]` route param → pick the verifying
 * merchant account (never from the body: MercadoPago `?account=<id>`, else the
 * system account; see webhookAuthority.ts) → `verifyWebhookSignature` →
 * `parseWebhookEvent` → `dispatchWebhookEvent`, which only lets the event
 * touch tenants that account may affect.
 *
 * NO `requireUserWithRole` / auth here: webhooks are provider-to-server calls.
 * Signature verification is the sole auth mechanism (consistent with the prior
 * PayPal webhook route).
 *
 * HTTP status contract (providers retry on non-2xx):
 *   - unknown provider → 404; invalid signature → 401 (never processed).
 *   - processing failure → the dispatcher re-throws (after releasing its dedup
 *     claim) and `apiHandler` maps it to 5xx, so the provider retries.
 *   - a retryable `error` result (record not found yet) → the dispatcher releases
 *     its claim and throws `RetryableWebhookError` → 5xx, the provider retries.
 *   - other `{ status: "error" }` results are returned as 200 (acknowledged; the
 *     claim is marked `failed`, not `success`, so a redelivery is reprocessed).
 */
async function handleWebhook(
    req: Request,
): Promise<WebhookDispatchResult | Response> {
    // Provider is the last path segment (/api/webhooks/<provider>). Derived from
    // the URL because customApiHandler invokes handlers with (req) only — the
    // Next.js dynamic `params` object is not threaded through.
    const { pathname } = new URL(req.url);
    const segments = pathname.split("/").filter(Boolean);
    const providerName = segments[segments.length - 1] ?? "";

    if (!providerRegistry.list().includes(providerName)) {
        logger.error("Webhook for unregistered provider", { providerName });
        return NextResponse.json(
            { err: true, status: "error", message: "Unsupported payment provider" },
            { status: 404 },
        );
    }

    const rawBody = await readWebhookBody(req);
    if (rawBody instanceof Response) return rawBody;
    const body = parseWebhookJson(rawBody);
    if (body instanceof Response) return body;
    const systemTenantId = requireSystemTenantId();

    // Convert Next.js Headers to a plain object (providers use bracket access).
    const headers: Record<string, string> = {};
    req.headers.forEach((value, key) => {
        headers[key] = value;
    });

    // The verifying account comes from the URL, never the (unsigned) body.
    const accountParam = new URL(req.url).searchParams.get("account");
    const readDeps = { getDataFromDb, models: basicModels };
    const resolution = await resolveWebhookMerchantAccount(
        { provider: providerName, accountParam, systemTenantId },
        readDeps,
    );
    if (!resolution.account) {
        logger.error("No connected merchant account for webhook", {
            providerName,
            reason: resolution.reason,
        });
        if (accountParam !== null) {
            return NextResponse.json(
                { err: true, status: "error", message: "Unknown merchant account" },
                { status: 404 },
            );
        }
        return { status: "error", message: "Payment provider not configured" };
    }

    const merchantAccount = resolution.account;
    const verificationTenantId = String(merchantAccount.tenantId);
    const provider = providerRegistry.resolve(providerName)({
        merchantAccount,
        tenantId: verificationTenantId,
    });

    // SECURITY: verify signature BEFORE processing. Reject on failure.
    const isValid = await provider.verifyWebhookSignature(headers, body);
    if (!isValid) {
        logger.error("Invalid webhook signature - rejecting", { providerName });
        return NextResponse.json(
            { err: true, status: "error", message: "Invalid webhook signature" },
            { status: 401 },
        );
    }

    logger.info("Webhook signature verified", {
        providerName,
        verificationTenantId,
        merchantAccountId: String(merchantAccount._id),
        payload: sanitizeWebhookPayload(body),
    });

    const canonicalEvent = await provider.parseWebhookEvent(headers, body, {
        systemTenantId,
        models: basicModels,
        getDataFromDb,
    });

    const mapPaymentStatus = hasMapPaymentStatus(provider)
        ? provider.mapPaymentStatus.bind(provider)
        : undefined;

    return await dispatchWebhookEvent(
        canonicalEvent,
        {
            getDataFromDb,
            addItemToDb,
            updateItemFromDb,
            // Releases the dedup claim on processing failure so retries reprocess.
            deleteItemFromDb,
            secureBroadcast: (args) => secureBroadcast(args),
            mapPaymentStatus,
            models: basicModels,
            // Platform events never change a billing-off workspace's status.
            isBillingEnabledForIndustry,
            authority: buildWebhookAuthority(
                { provider: providerName, merchantAccount },
                readDeps,
            ),
            retryWindowMs: readRetryWindowMs(),
            // Lapse email when a suspension / refund / expiry pauses the tenant.
            sendEmails,
        },
        providerName,
    );
}

/** `PAYMENT_WEBHOOK_RETRY_WINDOW_HOURS` (positive number), else the 6h default. */
function readRetryWindowMs(): number {
    const hours = Number(process.env.PAYMENT_WEBHOOK_RETRY_WINDOW_HOURS);
    return Number.isFinite(hours) && hours > 0 ? hours * 60 * 60 * 1000 : WEBHOOK_RETRY_WINDOW_MS;
}

export const POST = apiHandler(
    { POST: handleWebhook },
    {
        rateLimit: {
            strategy: "fixed-window",
            prefix: "webhooks-provider",
            limit: 300,
            windowMs: 60_000,
            keyBy: ["ip"],
        },
    },
);
