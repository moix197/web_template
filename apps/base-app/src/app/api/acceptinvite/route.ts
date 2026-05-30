// Auth not migrated to middleware — this route is the auth bootstrap for
// invite acceptance: the caller is NOT yet a member of the target tenant,
// so the membership lookup must run against `category: "invites"` (looking
// up the invite record), not `"userTenants"`. The shared `authMiddleware`
// hardcodes `category: "userTenants"` per the CLAUDE.md invariant, which
// makes this flow incompatible with the framework. Inline call retained.
// See plans/API_MIDDLEWARE_FRAMEWORK.md Phase 8.
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { addItemToDb, checkIfItemExistsOnDb, updateItemFromDb } from "@moix197/db/server";
import { checkDateIsAfterToday } from "@moix197/validation";
import { hashToken } from "@moix197/helpers/src/utils";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

interface CreateRequestBody {
    category: string;
    data: Record<string, unknown>;
    token: string;
    tenantId: string;
}

interface CreateResponse {
    err?: boolean;
    message: string;
    value: {
        _id?: string;
        [key: string]: unknown;
    };
}

async function accepInvite(req: Request): Promise<CreateResponse> {
    const body = (await req.json()) as CreateRequestBody;
    const { token, tenantId } = body;

    const { userToken } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        category: "invites",
        secret: process.env.NEXTAUTH_SECRET!,
        data: { tenantId: tenantId },
    });

    const tokenHash = hashToken(token);

    const inviteItem = await checkIfItemExistsOnDb({
        category: "invites",
        data: {
            tokenHash,
            tenantId,
            account: userToken.account,
            status: "pending",
        },
        models: basicModels,
        populate: {
            path: "tenantId",
        },
    });

    if (!checkDateIsAfterToday(inviteItem.expiresAt)) {
        throw new UserFacingError({ key: "errors.invitationExpired", statusCode: 410 });
    }

    const userTenantResult = await addItemToDb({
        category: "userTenants",
        data: {
            userId: userToken.id,
            tenantId: inviteItem?.tenantId?._id,
            role: inviteItem.role,
            display: { email: inviteItem.account, name: userToken.name },
            status: "active",
        },
        models: basicModels,
    });
    //TODO ADD OPTION TO REJECT THE WORKSPACE INVITATION

    const webhookTenantId = inviteItem?.tenantId?._id?.toString() || "";

    await secureBroadcast({
        event: "category:itemCreated",
        category: "userTenants",
        itemId: userTenantResult._id?.toString() || "",
        tenantId: webhookTenantId,
    });

    await updateItemFromDb({
        id: inviteItem?._id,
        category: "invites",
        data: { status: "accepted" },
        models: basicModels,
    });

    await secureBroadcast({
        event: "category:itemUpdated",
        category: "invites",
        itemId: inviteItem._id?.toString() || "",
        tenantId: webhookTenantId,
    });

    const workspaceName = inviteItem?.tenantId?.name || "";
    return {
        message: serverT("success.workspaceJoined", { workspaceName }),
        value: {
            tenantSlug: inviteItem?.tenantId?.slug,
            tenantId: inviteItem?.tenantId?._id?.toString(),
        },
    };
}

export const POST = apiHandler(
    { POST: accepInvite },
    {
        rateLimit: {
            strategy: "sliding-window",
            limit: 10,
            windowMs: 60_000,
            keyBy: ["ip"],
        },
    },
);
