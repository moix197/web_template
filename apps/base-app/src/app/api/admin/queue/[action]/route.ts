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

interface ActionRequestBody {
    queueName?: unknown;
    jobId?: unknown;
    confirm?: unknown;
}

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

    const body = (await req.json().catch(() => ({}))) as ActionRequestBody;

    // UX guard — every mutation requires explicit confirmation from the
    // client dialog. Not a security boundary (that is the auth gate above).
    if (body?.confirm !== true) {
        throw new UserFacingError({ key: "errors.confirmationRequired", statusCode: 400 });
    }

    const queueName =
        typeof body.queueName === "string" ? body.queueName : "";
    if (!isValidQueueName(queueName)) {
        throw new UserFacingError({
            key: "errors.invalidQueueName",
            args: { validNames: VALID_QUEUE_NAMES.join(", ") },
            statusCode: 400,
        });
    }

    const jobId = typeof body.jobId === "string" ? body.jobId : undefined;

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
