/**
 * POST /api/auth/pwa-bridge/create
 *
 * Creates a short-lived bridge session for the PWA Google sign-in.
 * Unauthenticated (the caller has no session yet).
 *
 * Request body: { provider: "google" } (Gmail connect bridges are created by
 * the authenticated `GET /api/email/connect/gmail?pwa=1`).
 *
 * Response: { loginSessionId, pollSecret, pairingCode, expiresAt }.
 * - `loginSessionId` is generated server-side (never taken from the body).
 * - `pollSecret` is returned only here, only to this caller (stored hashed);
 *   `poll` requires it, so the id alone (it travels in URLs) is useless.
 * - `pairingCode` is shown by the app; the user types it on the browser
 *   confirm page, so nobody can complete a bridge they did not start.
 *
 * Rate limit: 10 req / 60 s per IP (fixed window, durable across instances).
 * With no client IP: one site-wide bucket, RATE_LIMIT_NO_IP_PWA_BRIDGE_CREATE
 * (default 60) / 60 s.
 */
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { durableIpRateLimit, noIpSiteWideLimit } from "@/lib/durableIpRateLimit";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { connectToDatabase } from "@moix197/db/server";
import { createBridgeSession } from "@/lib/pwaBridgeSession";
import { isRecord } from "@moix197/helpers";

async function handleCreate(req: Request) {
    const body: unknown = await req.json().catch(() => null);
    const provider = isRecord(body) ? body.provider : undefined;

    if (!provider || typeof provider !== "string") {
        throw new UserFacingError({ key: "errors.providerRequired", statusCode: 400 });
    }
    if (provider !== "google") {
        throw new UserFacingError({ key: "errors.invalidProvider", statusCode: 400 });
    }

    await connectToDatabase();
    const created = await createBridgeSession("google", basicModels);

    return {
        loginSessionId: created.loginSessionId,
        pollSecret: created.pollSecret,
        pairingCode: created.pairingCode,
        expiresAt: created.expiresAt,
    };
}

export const POST = apiHandler(
    { POST: handleCreate },
    {
        rateLimit: durableIpRateLimit("auth-pwa-bridge-create", 10, {
            noIpLimit: noIpSiteWideLimit("RATE_LIMIT_NO_IP_PWA_BRIDGE_CREATE", 60),
        }),
    },
);
