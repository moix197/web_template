import { NextResponse } from "next/server";
import { setupEmailIntegrations } from "@/config/setupEmailIntegrations";
import { setupMailer } from "@/config/setupMailer";
import { basicModels } from "@/data/models/models";
import { getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import {
    exchangeCodeForTokens,
    getConnectedEmail,
    registerWatch,
} from "@moix197/email-integrations/server";
import jwt from "jsonwebtoken";
import { completeBridgeSession } from "@/lib/pwaBridgeSession";

export async function GET(req: Request): Promise<NextResponse> {
    // Ensure config is loaded (this route is not wrapped in customApiHandler)
    setupEmailIntegrations();
    setupMailer();

    const url = new URL(req.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const error = url.searchParams.get("error");

    if (error || !code || !state) {
        return NextResponse.redirect(new URL("/dashboard?emailConnect=error", req.url));
    }

    try {
        // Verify state JWT
        const stateSecret = process.env.EMAIL_INTEGRATION_STATE_SECRET;
        if (!stateSecret) throw new Error("State secret not configured");

        const payload = jwt.verify(state, stateSecret) as {
            tenantId: string;
            userTenantId: string;
            nonce: string;
            loginSessionId?: string;
        };

        const { tenantId, loginSessionId } = payload;

        // Exchange code for tokens
        const tokens = await exchangeCodeForTokens(code);

        // Get the Gmail address
        const email = await getConnectedEmail(tokens.accessToken);

        // Check for existing integration (reconnect)
        const existing = await getDataFromDb({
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
            });
            await secureBroadcast({ event: "category:itemUpdated", category: "emailIntegrations", itemId: existing[0]._id.toString(), tenantId }).catch(() => {});
        } else {
            // New integration
            const created = await addItemToDb({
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

        return NextResponse.redirect(new URL("/dashboard?emailConnect=success", req.url));
    } catch (err) {
        console.error("[Gmail callback] Error:", err);
        return NextResponse.redirect(new URL("/dashboard?emailConnect=error", req.url));
    }
}
