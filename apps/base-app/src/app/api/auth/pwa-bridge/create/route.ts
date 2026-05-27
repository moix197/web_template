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
 * Idempotency: checks for an existing unexpired "pending" session for the
 * same requesting IP + provider before inserting. Returns the existing
 * session if found, preventing burst-create abuse from the same client.
 *
 * Rate limit: 10 req / 60 s per IP (sliding window).
 */
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { connectToDatabase, getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { createBridgeSession } from "@/lib/pwaBridgeSession";
import crypto from "crypto";

const ALLOWED_PROVIDERS = ["google", "gmail"] as const;
type AllowedProvider = (typeof ALLOWED_PROVIDERS)[number];

async function handleCreate(req: Request) {
    const body = await req.json();
    const { provider } = body;

    if (!provider || typeof provider !== "string") {
        throw new UserFacingError("provider is required", 400);
    }

    if (!ALLOWED_PROVIDERS.includes(provider as AllowedProvider)) {
        throw new UserFacingError(
            `Invalid provider "${provider}". Must be one of: ${ALLOWED_PROVIDERS.join(", ")}`,
            400,
        );
    }

    await connectToDatabase();

    // Soft idempotency guard: return existing unexpired "pending" session
    // for the same IP + provider to prevent burst-create abuse.
    const forwardedFor = req.headers.get("x-forwarded-for");
    const requestIp = forwardedFor ? forwardedFor.split(",")[0].trim() : "unknown";

    const ttlCutoff = new Date(Date.now());
    const existing = await getDataFromDb({
        category: "pwaLoginSessions",
        data: {
            provider,
            status: "pending",
            createdBy_ip: requestIp,
            expiresAt: { $gt: ttlCutoff },
        },
        models: basicModels,
    });

    if (existing && Array.isArray(existing) && existing.length > 0) {
        const existingDoc = existing[0];
        return {
            loginSessionId: existingDoc.loginSessionId,
            expiresAt: existingDoc.expiresAt,
        };
    }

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
        rateLimit: {
            strategy: "sliding-window",
            limit: 10,
            windowMs: 60_000,
            keyBy: ["ip"],
        },
    },
);
