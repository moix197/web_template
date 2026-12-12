// Destructive queue operations endpoint — drain / retry / remove.
//
// Security: `requireUserWithRole({ allowedSystemRoles: ["owner"] })` is the
// authorization boundary. The `confirm: true` body field is an additional UX
// guard so accidental fetches (e.g. from devtools or a misconfigured tool)
// cannot mutate live queue state without an explicit confirmation flag from
// the client confirmation dialog.
//
// Both `action` (path) and `queueName` (body) are validated against
// allowlists before any BullMQ call.

import { requireSystemTenantId } from "@/lib/systemTenant";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";
import {
    QueueManager,
    VALID_QUEUE_NAMES,
    isValidQueueName,
} from "@moix197/queue/server";
import { parseRequestBody } from "@/lib/parseRequestBody";
import { z } from "zod";

const VALID_ACTIONS = ["drain", "retry", "remove"] as const;
type QueueAction = (typeof VALID_ACTIONS)[number];

function isValidAction(value: string): value is QueueAction {
    return (VALID_ACTIONS as readonly string[]).includes(value);
}

function describeSuccess(action: QueueAction, queueName: string, jobId?: string): string {
    if (action === "drain") return `Drained queue "${queueName}"`;
    if (action === "retry") return `Retrying job ${jobId} on "${queueName}"`;
    return `Removed job ${jobId} from "${queueName}"`;
}

/** Non-strings are tolerated as before: they become the fallback, then fail the checks below. */
const stringOr = <T extends string | undefined>(fallback: T) =>
    z.unknown().optional().transform((value): string | T => (typeof value === "string" ? value : fallback));

// Key order = check order: confirm first. Only `confirm` (or a non-object
// body) can fail the parse; the queueName allowlist and the jobId requirement
// stay in the handler so they keep their own error args.
const queueActionBody = z.object({
    confirm: z.literal(true),
    queueName: stringOr(""),
    jobId: stringOr(undefined),
});

interface ActionResponse {
    result: {
        action: QueueAction;
        queueName: string;
        jobId?: string;
        ok: true;
    };
    message: string;
}

async function runQueueAction(req: Request): Promise<ActionResponse> {
    await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner"],
        secret: getSessionSecret(),
        category: "userTenants",
        models: basicModels,
        data: { tenantId: requireSystemTenantId() },
        populate: { path: "tenantId" },
    });

    // Action allowlist — derived from URL path segment.
    const { pathname } = new URL(req.url);
    const segments = pathname.split("/").filter(Boolean);
    const actionParam = segments[segments.length - 1] ?? "";
    if (!isValidAction(actionParam)) {
        throw new UserFacingError({
            key: "errors.invalidQueueAction",
            args: { validActions: VALID_ACTIONS.join(", ") },
            statusCode: 400,
        });
    }
    const action: QueueAction = actionParam;

    // UX guard — every mutation requires explicit confirmation (`confirm: true`)
    // from the client dialog. Not a security boundary (that is the auth gate above).
    const { queueName, jobId } = parseRequestBody(
        queueActionBody,
        await req.json().catch(() => ({})),
        () => ({ key: "errors.confirmationRequired", statusCode: 400 }),
    );

    if (!isValidQueueName(queueName)) {
        throw new UserFacingError({
            key: "errors.invalidQueueName",
            args: { validNames: VALID_QUEUE_NAMES.join(", ") },
            statusCode: 400,
        });
    }

    await dispatchAction(action, queueName, jobId);

    return { result: { action, queueName, jobId, ok: true }, message: describeSuccess(action, queueName, jobId) };
}

async function dispatchAction(
    action: QueueAction,
    queueName: string,
    jobId: string | undefined,
): Promise<void> {
    if (action === "drain") {
        await QueueManager.drainQueue(queueName);
        return;
    }
    if (!jobId) {
        throw new UserFacingError({
            key: "errors.jobIdRequired",
            args: { action },
            statusCode: 400,
        });
    }
    if (action === "retry") {
        await QueueManager.retryJob(queueName, jobId);
        return;
    }
    // action === "remove"
    await QueueManager.removeJob(queueName, jobId);
}

export const POST = apiHandler({ POST: runQueueAction });
