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
    parsePaymentReference,
    dispatchWebhookEvent,
} from "@moix197/payments/server";
import type { WebhookDispatchResult } from "@moix197/payments/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { logger, sanitizeWebhookPayload } from "@moix197/observability/server";

/**
 * Dynamic, provider-agnostic webhook route.
 *
 * Flow: resolve provider from the `[provider]` route param → fetch the connected
 * merchant account → `verifyWebhookSignature` → `parseWebhookEvent` →
 * `dispatchWebhookEvent`.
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

    const rawBody = await req.text();
    const body = JSON.parse(rawBody);
    const systemTenantId = process.env.SYSTEM_TENANT_ID!;

    // Convert Next.js Headers to a plain object (providers use bracket access).
    const headers: Record<string, string> = {};
    req.headers.forEach((value, key) => {
        headers[key] = value;
    });

    // Resolve the tenant whose merchant account verifies this webhook.
    // One-time payment events embed the tenant in `custom_id`; everything else
    // (subscriptions / platform billing) uses the SYSTEM tenant.
    let verificationTenantId = systemTenantId;
    const customId =
        body?.resource?.custom_id ||
        body?.resource?.purchase_units?.[0]?.custom_id ||
        "";
    if (customId) {
        const referenceData = parsePaymentReference({
            referenceString: customId,
            provider: providerName as "paypal" | "mercadopago",
        });
        if (referenceData?.tenantId) {
            verificationTenantId = referenceData.tenantId;
        }
    }

    const merchantAccounts = await getDataFromDb({
        category: "merchantAccounts",
        data: {
            tenantId: verificationTenantId,
            provider: providerName,
            status: "connected",
        },
        models: basicModels,
    });

    if (!merchantAccounts || merchantAccounts.length === 0) {
        logger.error("No connected merchant account for webhook", {
            providerName,
            verificationTenantId,
        });
        return { status: "error", message: "Payment provider not configured" };
    }

    const merchantAccount = merchantAccounts[0];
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
        payload: sanitizeWebhookPayload(body),
    });

    const canonicalEvent = await provider.parseWebhookEvent(headers, body, {
        systemTenantId,
        models: basicModels,
        getDataFromDb,
    });

    const mapPaymentStatus = (provider as any).mapPaymentStatus
        ? (provider as any).mapPaymentStatus.bind(provider)
        : undefined;

    return await dispatchWebhookEvent(
        canonicalEvent,
        {
            getDataFromDb,
            addItemToDb,
            updateItemFromDb,
            // Releases the dedup claim on processing failure so retries reprocess.
            deleteItemFromDb,
            // The dispatcher only emits the known category:item* events;
            // adapt the wider dep signature to secureBroadcast's narrow union.
            secureBroadcast: (args) =>
                secureBroadcast(
                    args as Parameters<typeof secureBroadcast>[0],
                ),
            mapPaymentStatus,
            models: basicModels,
        },
        providerName,
    );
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
