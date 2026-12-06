import { NextResponse } from "next/server";
import { setupEmailIntegrations } from "@/config/setupEmailIntegrations";
import { getEmailIntegrationsConfig } from "@moix197/email-integrations/config";
import { basicModels } from "@/data/models/models";
import { getDataFromDb } from "@moix197/db/server";
import { handleGmailPush } from "./handler";

// Inline queue jobs (QUEUE_DRIVER=inline) run in after() within this budget
export const maxDuration = 60;

export async function POST(req: Request): Promise<NextResponse> {
    setupEmailIntegrations();
    const cfg = getEmailIntegrationsConfig();
    const rawBody = await req.text();
    const authHeader = req.headers.get("Authorization");

    await handleGmailPush(rawBody, authHeader, {
        getDataFromDb,
        models: basicModels,
        pubsubAudience: cfg.gmail.pubsubAudience,
        pubsubServiceAccount: cfg.gmail.pubsubServiceAccount,
    });

    return NextResponse.json({ ok: true }, { status: 200 });
}
