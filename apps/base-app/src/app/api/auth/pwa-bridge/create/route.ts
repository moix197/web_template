/**
 * POST /api/auth/pwa-bridge/create
 *
 * Creates a short-lived bridge session for the PWA OAuth flow.
 * This endpoint is unauthenticated — the caller has no session yet.
 *
 * Request body: { provider: "google" | "gmail" }
 *
 * The `loginSessionId` is always generated server-side via
 * `crypto.randomUUID()`. Any `loginSessionId` field in the request body
 * is silently ignored. This prevents session fixation: an attacker cannot
 * pre-seed a known id and then social-engineer a victim into using it.
 *
 * Rate limit: 10 req / 60 s per IP (fixed window, durable across instances).
 * With no client IP: one site-wide bucket, RATE_LIMIT_NO_IP_PWA_BRIDGE_CREATE
 * (default 60) / 60 s.
 */
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { durableIpRateLimit, noIpSiteWideLimit } from "@/lib/durableIpRateLimit";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { connectToDatabase, addItemToDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { createBridgeSession, ALLOWED_PROVIDERS } from "@/lib/pwaBridgeSession";
import crypto from "crypto";

type AllowedProvider = (typeof ALLOWED_PROVIDERS)[number];

async function handleCreate(req: Request) {
    const body = await req.json();
    const { provider } = body;

    if (!provider || typeof provider !== "string") {
        throw new UserFacingError({ key: "errors.providerRequired", statusCode: 400 });
    }

    if (!ALLOWED_PROVIDERS.includes(provider as AllowedProvider)) {
        throw new UserFacingError({ key: "errors.invalidProvider", statusCode: 400 });
    }

    await connectToDatabase();

    // Generate loginSessionId server-side — never accept from client body.
    const loginSessionId = crypto.randomUUID();

    const doc = await createBridgeSession(loginSessionId, provider, basicModels, {
        addItemToDb,
        getDataFromDb,
        updateItemFromDb,
    });

    return {
        loginSessionId: doc.loginSessionId,
        expiresAt: doc.expiresAt,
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
