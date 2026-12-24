// /api/account/daily-summary: the signed-in person's own choice about the daily
// summary email. The person always comes from the session, never from the request.
//   GET                      -> { enabled, isSending }
//   POST { enabled: boolean } -> the same, as stored afterwards
// `isSending`: whether this deployment sends the summary at all.

import { z } from "zod";
import { getRequestContext, UserFacingError } from "@moix197/next-server";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { isNotificationDigestEnabled } from "@/config/scheduledJobs";
import { readDailySummaryChoice, saveDailySummaryChoice } from "@/lib/dailySummaryChoice";
import { parseRequestBody } from "@/lib/parseRequestBody";

const choiceSchema = z.object({ enabled: z.boolean() });

function requireUserId(): string {
    const { userToken } = getRequestContext();
    if (!userToken?.id) throw new UserFacingError({ key: "errors.forbidden", statusCode: 403 });
    return userToken.id;
}

async function readChoice() {
    return { enabled: await readDailySummaryChoice(requireUserId()), isSending: isNotificationDigestEnabled() };
}

async function saveChoice() {
    const { enabled } = parseRequestBody(choiceSchema, getRequestContext().body, () => ({
        key: "errors.invalidId",
        statusCode: 400,
    }));
    await saveDailySummaryChoice(requireUserId(), enabled);
    return readChoice();
}

export const GET = apiHandler(
    { GET: readChoice },
    { auth: { action: "read", systemRoles: ["owner", "user"] } },
);

export const POST = apiHandler(
    { POST: saveChoice },
    { auth: { action: "update", systemRoles: ["owner", "user"] } },
);
