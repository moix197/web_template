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
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";
import {
    addItemToDb,
    checkIfItemExistsOnDb,
    findOneAndUpdateInDb,
} from "@moix197/db/server";
import { checkDateIsAfterToday } from "@moix197/validation";
import { hashToken } from "@moix197/helpers/src/utils";
import { isObjectIdString } from "@moix197/helpers/src/objectId";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { normalizeEmail } from "@moix197/helpers/src/normalizeEmail";
import type { IdLike } from "@moix197/helpers";
import type { PopulatedTenant, VerifiedSessionUser } from "@moix197/auth/src/types";

interface AcceptInviteBody {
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

/** A pending `invites` row with `tenantId` populated (read defensively: the ref may dangle). */
interface PendingInviteRow {
    _id: IdLike;
    tenantId?: Pick<PopulatedTenant, "_id" | "name" | "slug"> | null;
    role: string;
    account?: string;
    /**
     * Stored as a `Date`; typed as `checkDateIsAfterToday`'s (too narrow)
     * `string` parameter, which passes it straight to `new Date(...)`.
     */
    expiresAt: Parameters<typeof checkDateIsAfterToday>[0];
}

/** Rejects non-string / malformed input before it reaches a Mongo filter. */
function parseAcceptInviteBody(body: unknown): AcceptInviteBody {
    const { token, tenantId } = (body ?? {}) as Record<string, unknown>;
    if (typeof token !== "string" || !token || !isObjectIdString(tenantId)) {
        throw new UserFacingError({ key: "errors.invalidId", statusCode: 400 });
    }
    return { token, tenantId };
}

async function findPendingInvite(tokenHash: string, tenantId: string, account: unknown) {
    const invite = await checkIfItemExistsOnDb<PendingInviteRow>({
        category: "invites",
        data: { tokenHash, tenantId, account, status: "pending" },
        models: basicModels,
        populate: { path: "tenantId" },
        skipNotFound: true,
    });
    if (!invite) {
        throw new UserFacingError({ key: "errors.itemNotFound", statusCode: 404 });
    }
    return invite;
}

async function assertNotAlreadyMember(tenantId: string, userId: string) {
    const existing = await checkIfItemExistsOnDb({
        category: "userTenants",
        data: { tenantId, userId },
        models: basicModels,
        skipNotFound: true,
    });
    if (existing) {
        throw new UserFacingError({ key: "errors.alreadyWorkspaceMember", statusCode: 409 });
    }
}

/**
 * Single conditional update (pending -> accepted): of two concurrent accepts
 * only one gets the pre-update doc back; the other gets null and stops before
 * creating a membership.
 */
async function claimInvite(inviteId: unknown, tenantId: string) {
    const claimed = await findOneAndUpdateInDb({
        category: "invites",
        filter: { _id: inviteId, tenantId, status: "pending" },
        update: { status: "accepted" },
        models: basicModels,
    });
    if (!claimed) {
        throw new UserFacingError({ key: "errors.itemNotFound", statusCode: 409 });
    }
}

/** If the membership insert fails, put the claimed invite back to pending. */
async function createMembershipOrReleaseInvite(
    inviteItem: PendingInviteRow,
    userToken: Pick<VerifiedSessionUser, "id" | "name">,
) {
    try {
        return await addItemToDb<{ _id?: IdLike }>({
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
    } catch (error) {
        await findOneAndUpdateInDb({
            category: "invites",
            filter: {
                _id: inviteItem._id,
                tenantId: inviteItem?.tenantId?._id,
                status: "accepted",
            },
            update: { status: "pending" },
            models: basicModels,
        });
        throw error;
    }
}

async function accepInvite(req: Request): Promise<CreateResponse> {
    const { token, tenantId } = parseAcceptInviteBody(await req.json());

    const { userToken } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        category: "invites",
        secret: getSessionSecret(),
        data: { tenantId: tenantId },
    });

    // Invites are stored normalised; a pre-normalisation session may carry
    // the account with its original case.
    const inviteItem = await findPendingInvite(
        hashToken(token),
        tenantId,
        typeof userToken.account === "string" ? normalizeEmail(userToken.account) : userToken.account,
    );

    if (!checkDateIsAfterToday(inviteItem.expiresAt)) {
        throw new UserFacingError({ key: "errors.invitationExpired", statusCode: 410 });
    }

    await assertNotAlreadyMember(tenantId, userToken.id);
    await claimInvite(inviteItem._id, tenantId);

    const userTenantResult = await createMembershipOrReleaseInvite(
        inviteItem,
        userToken,
    );
    //TODO ADD OPTION TO REJECT THE WORKSPACE INVITATION

    const webhookTenantId = inviteItem?.tenantId?._id?.toString() || "";

    await secureBroadcast({
        event: "category:itemCreated",
        category: "userTenants",
        itemId: userTenantResult._id?.toString() || "",
        tenantId: webhookTenantId,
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
            prefix: "accept-invite",
            limit: 10,
            windowMs: 60_000,
            keyBy: ["ip"],
        },
    },
);
