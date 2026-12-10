import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { setupEmailIntegrations } from "@/config/setupEmailIntegrations";
import { getEmailIntegrationsConfig } from "@moix197/email-integrations/config";
import { basicModels } from "@/data/models/models";
import { getDataFromDb } from "@moix197/db/server";
import { rateLimitWebhook, RateLimitError } from "@moix197/rate-limit/server";
import { handleGmailPush } from "./handler";
import { readWebhookBody } from "@/lib/boundedRequestBody";
import { refuseUndeployedRoute } from "@/lib/routeDeploymentGate";

// Inline queue jobs (QUEUE_DRIVER=inline) run in after() within this budget
export const maxDuration = 60;

export async function POST(req: NextRequest): Promise<Response> {
    // The feature gate's deployment layer (this route is outside customApiHandler): 404 without gmail
    const refused = refuseUndeployedRoute(req);
    if (refused) return refused;

    try {
        await rateLimitWebhook(req, { source: "gmail" });
    } catch (err) {
        if (err instanceof RateLimitError) {
            return NextResponse.json(
                { err: true, message: err.message },
                { status: 429, headers: err.headers },
            );
        }
        throw err;
    }

    setupEmailIntegrations();
    const cfg = getEmailIntegrationsConfig();
    const rawBody = await readWebhookBody(req);
    if (rawBody instanceof Response) return rawBody;
    const authHeader = req.headers.get("Authorization");

    await handleGmailPush(rawBody, authHeader, {
        getDataFromDb,
        models: basicModels,
        pubsubAudience: cfg.gmail.pubsubAudience,
        pubsubServiceAccount: cfg.gmail.pubsubServiceAccount,
    });

    return NextResponse.json({ ok: true }, { status: 200 });
}
