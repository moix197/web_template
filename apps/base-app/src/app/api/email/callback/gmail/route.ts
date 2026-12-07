import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { setupEmailIntegrations } from "@/config/setupEmailIntegrations";
import { setupMailer } from "@/config/setupMailer";
import { basicModels } from "@/data/models/models";
import { getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import type { IdLike } from "@moix197/helpers";
import {
    exchangeCodeForTokens,
    getConnectedEmail,
    registerWatch,
} from "@moix197/email-integrations/server";
import { completeBridgeSession, isPendingBridgeSession } from "@/lib/pwaBridgeSession";
import { requireUserWithRole } from "@moix197/web_auth";
import { setupAuth } from "@/config/setupAuth";
import {
    GMAIL_OAUTH_NONCE_COOKIE,
    GMAIL_OAUTH_NONCE_COOKIE_PATH,
    verifyGmailOAuthState,
} from "@/lib/gmailOAuthState";

/** `emailIntegrations` row: only its id is read. */
interface EmailIntegrationRow {
    _id: IdLike;
}

// Membership of the logged-in user in the state's tenant (same guard as the connect route)
async function getSessionUserTenantId(req: Request, tenantId: string): Promise<string | null> {
    const { userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: ["emailIntegrations:create"],
        models: basicModels,
        action: "create",
        category: "userTenants",
        data: { tenantId },
        secret: process.env.NEXTAUTH_SECRET!,
        populate: { path: "tenantId" },
    });
    return userTenant?._id?.toString() ?? null;
}

function redirectAndClearNonce(req: Request, outcome: "success" | "error"): NextResponse {
    const res = NextResponse.redirect(new URL(`/dashboard?emailConnect=${outcome}`, req.url));
    res.cookies.delete({ name: GMAIL_OAUTH_NONCE_COOKIE, path: GMAIL_OAUTH_NONCE_COOKIE_PATH });
    return res;
}

export async function GET(req: Request): Promise<NextResponse> {
    // Ensure config is loaded (this route is not wrapped in customApiHandler)
    setupAuth();
    setupEmailIntegrations();
    setupMailer();

    const url = new URL(req.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const error = url.searchParams.get("error");

    if (error || !code || !state) {
        return redirectAndClearNonce(req, "error");
    }

    try {
        const cookieNonce = (await cookies()).get(GMAIL_OAUTH_NONCE_COOKIE)?.value;
        const { tenantId, loginSessionId } = await verifyGmailOAuthState(state, cookieNonce, {
            stateSecret: process.env.EMAIL_INTEGRATION_STATE_SECRET,
            getSessionUserTenantId: (stateTenantId) => getSessionUserTenantId(req, stateTenantId),
            isPendingGmailBridgeSession: (sessionId) =>
                isPendingBridgeSession(sessionId, "gmail", basicModels),
        });

        // Exchange code for tokens
        const tokens = await exchangeCodeForTokens(code);

        // Get the Gmail address
        const email = await getConnectedEmail(tokens.accessToken);

        // Check for existing integration (reconnect)
        const existing = await getDataFromDb<EmailIntegrationRow>({
            category: "emailIntegrations",
            data: { tenantId, provider: "gmail", email },
            models: basicModels,
        });

        // Register Gmail push watch (skipped in local/development — Gmail cannot reach localhost)
        // In staging/production this runs unconditionally; missing GMAIL_PUBSUB_TOPIC will throw and fail loudly.
        let watchResult: { historyId: string | null; watchExpiry: Date | null } = { historyId: null, watchExpiry: null };
        if (process.env.GMAIL_PUBSUB_TOPIC) {
            watchResult = await registerWatch(tokens);
        }

        const credentialData = {
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            tokenExpiry: tokens.tokenExpiry,
        };

        if (existing && existing.length > 0) {
            // Reconnect: upsert existing doc
            await updateItemFromDb({
                category: "emailIntegrations",
                id: existing[0]._id.toString(),
                data: {
                    status: "connected",
                    credentials: credentialData,
                    disconnectReason: undefined,
                    syncStatus: "ok",
                    historyId: watchResult.historyId,
                    watchExpiry: watchResult.watchExpiry,
                    scopes: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.modify"],
                },
                models: basicModels,
                filterValues: { tenantId },
            });
            await secureBroadcast({ event: "category:itemUpdated", category: "emailIntegrations", itemId: existing[0]._id.toString(), tenantId }).catch(() => {});
        } else {
            // New integration
            const created = await addItemToDb<EmailIntegrationRow>({
                category: "emailIntegrations",
                data: {
                    tenantId,
                    provider: "gmail",
                    status: "connected",
                    email,
                    credentials: credentialData,
                    historyId: watchResult.historyId,
                    watchExpiry: watchResult.watchExpiry,
                    scopes: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.modify"],
                    syncStatus: "ok",
                },
                models: basicModels,
            });
            if (created) {
                await secureBroadcast({ event: "category:itemCreated", category: "emailIntegrations", itemId: created._id.toString(), tenantId }).catch(() => {});
            }
        }

        // If this connect was initiated from a PWA bridge flow, signal completion
        // and redirect to the bridge-done page so the system browser shows context.
        if (loginSessionId) {
            await completeBridgeSession(loginSessionId, "", basicModels);
            return NextResponse.redirect(
                new URL("/auth/pwa-bridge-done?result=emailConnect=success", req.url),
            );
        }

        return redirectAndClearNonce(req, "success");
    } catch (err) {
        console.error("[Gmail callback] Error:", err);
        return redirectAndClearNonce(req, "error");
    }
}
