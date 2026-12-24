// /api/unsubscribe/daily-summary?token=...: turns the daily summary email off
// without signing in. The token (`lib/dailySummaryUnsubscribe.ts`) is the proof.
//   POST  from the confirm page, and from mail programs (one-click, RFC 8058).
//         The same answer whether or not the person still exists.
//   GET   changes nothing: mail scanners open links. Leads to the confirm page.

import { NextResponse } from "next/server";
import { UserFacingError } from "@moix197/next-server";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { durableIpRateLimit } from "@/lib/durableIpRateLimit";
import { saveDailySummaryChoice } from "@/lib/dailySummaryChoice";
import { readUnsubscribeToken, UNSUBSCRIBE_PAGE_PATH } from "@/lib/dailySummaryUnsubscribe";
import { getSiteUrl } from "@/lib/siteUrl";

const readToken = (req: Request) => new URL(req.url).searchParams.get("token") ?? "";

async function unsubscribe(req: Request) {
    const userId = readUnsubscribeToken(readToken(req));
    if (!userId) throw new UserFacingError({ key: "auth.invalidExpiredLink", statusCode: 400 });
    await saveDailySummaryChoice(userId, false);
    return {};
}

async function openConfirmPage(req: Request) {
    const page = new URL(UNSUBSCRIBE_PAGE_PATH, getSiteUrl() ?? req.url);
    page.searchParams.set("token", readToken(req));
    return NextResponse.redirect(page, { status: 303, headers: { "Cache-Control": "no-store" } });
}

export const GET = apiHandler({ GET: openConfirmPage });

// Mail providers send many people's one-click requests from few addresses, so
// this is higher than the sign-in limits; a token can't be guessed anyway.
export const POST = apiHandler(
    { POST: unsubscribe },
    { rateLimit: durableIpRateLimit("unsubscribe-daily-summary", 120, { noIpLimit: 600 }) },
);
