import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { addItemToDb, checkIfItemExistsOnDb, getDataFromDb, findOneAndUpdateInDb } from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";
import { buildOptionsResolver } from "@/data/roles/utils";
import { requireRouteTenantId } from "@/lib/routeContext";
import { createFormValues, generateInviteToken, normalizeEmail, type IdLike } from "@moix197/helpers";
import { idToString } from "@moix197/helpers/src/objectId";
import { emailEqualsIgnoringCase } from "@/lib/userAccountResolver";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { runConfigActions, runFieldListHooks } from "@moix197/helpers/server";
import { sendWorkspaceInviteEmail, buildInviteEmailContent } from "@moix197/mailer";
import { consumeWorkspaceInviteBudget } from "@/lib/inviteRateLimit";
import { buildTenantPinnedRead, getMembershipTenantId } from "@moix197/server-helpers";

// Always insert into the invites category; never trust a client-sent category.
const INVITES_CATEGORY = "invites";

interface CreateRequestBody {
    data: Record<string, unknown>;
    activeTenant?: { _id?: string };
}

/** The inserted `invites` document, returned to the client as-is. */
interface InsertedInvite {
    _id?: IdLike;
    [key: string]: unknown;
}

interface CreateResponse {
    err?: boolean;
    message: string;
    value: InsertedInvite;
}

async function create(): Promise<CreateResponse> {
    const ctx = getRequestContext();
    // `data` is unchecked: the validator below keeps only the invite form's fields.
    const body = ctx.body as CreateRequestBody;
    const userToken = ctx.userToken;
    const { userTenant } = ctx;
    // Server-resolved tenant (membership checked by the auth middleware).
    const tenantId = { tenantId: requireRouteTenantId(ctx) };

    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry,
    );

    const categoryConfig = activeTenantConfigs[INVITES_CATEGORY];
    const hookRead = buildTenantPinnedRead(checkIfItemExistsOnDb, getMembershipTenantId(userTenant));

    const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: activeTenantConfigs,
        category: INVITES_CATEGORY,
        values: body.data,
        validFields: createFormValues(categoryConfig?.forms?.create),
        resolveOptions: buildOptionsResolver(userTenant?.tenantId?.industry),
    });

    await runFieldListHooks({
        values: validatedValues,
        cfgForCat: categoryConfig,
        formName: "create",
        hookName: "beforeNew",
        tenantId: userTenant?.tenantId?._id,
        getCb: hookRead,
        models: basicModels,
    });

    const result = await runConfigActions({
        config: categoryConfig?.beforeNew,
        values: { ...validatedValues, ...tenantId },
        user: {
            ...userToken,
            userTenant: { ...((userTenant && userTenant) || {}) },
        },
        getCb: hookRead,
        models: basicModels,
    });

    const finalValues = result.resultValues;
    // Same canonical form as sign-in (the invites schema also lowercases)
    if (typeof finalValues.account === "string") {
        finalValues.account = normalizeEmail(finalValues.account);
    }

    // Guard 1: Check if invited user is already a tenant member
    // (display.email of older memberships may be mixed-case)
    const existingMember = await getDataFromDb({
        category: "userTenants",
        data: {
            tenantId: finalValues.tenantId,
            "display.email": typeof finalValues.account === "string"
                ? emailEqualsIgnoringCase(finalValues.account)
                : finalValues.account,
        },
        models: basicModels,
    });
    if (existingMember?.length > 0) {
        throw new UserFacingError({ key: "errors.alreadyWorkspaceMember", statusCode: 409 });
    }

    // Guard 2: Atomically find and revoke any pending invite for this email.
    // Using findOneAndUpdate (not read+write) to avoid a race condition where the
    // user accepts their invite between our read and our update.
    await findOneAndUpdateInDb({
        category: "invites",
        filter: { tenantId: finalValues.tenantId, account: finalValues.account, status: "pending" },
        update: { status: "revoked" },
        models: basicModels,
    });

    await consumeWorkspaceInviteBudget(ctx.req, {
        tenantId: tenantId.tenantId,
        userId: String(userToken?.id),
    });

    const { token, tokenHash } = generateInviteToken();
    finalValues.tokenHash = tokenHash;

    const approveUrl = `${process.env.BASE_URL}/dashboard/acceptinvite?tenantId=${finalValues.tenantId}&token=${token}`;
    const { subject: inviteSubject, body: inviteBody } = buildInviteEmailContent(
        userTenant?.tenantId,
        approveUrl,
    );

    const email = await sendWorkspaceInviteEmail({
        // Unchecked beyond the invite form's own validation rule.
        to: finalValues.account as string,
        workspaceName: userTenant?.tenantId?.name || "Workspace",
        approveUrl,
        subject: inviteSubject,
        body: inviteBody,
    });

    if (!email?.messageId)
        throw new UserFacingError({ key: "errors.invitationSendFailed", statusCode: 502 });

    const insertedItem = await addItemToDb<InsertedInvite>({
        category: INVITES_CATEGORY,
        data: finalValues,
        models: basicModels,
    });

    await secureBroadcast({
        event: "category:itemCreated",
        category: INVITES_CATEGORY,
        itemId: insertedItem._id?.toString() || "",
        tenantId: idToString(finalValues.tenantId) || "",
    });

    //TODO RETURN TOKEN AND JOIN CLAIM URL
    return {
        message: serverT("success.itemCreated", { category: INVITES_CATEGORY }),
        value: insertedItem,
    };
}

export const POST = apiHandler(
    { POST: create },
    {
        auth: {
            action: "create",
            systemRoles: ["owner", "user"],
            tenantRoles: ["owner"],
            tenantIdFrom: (ctx) => {
                const b = ctx.body as CreateRequestBody | null;
                const id: unknown = b?.activeTenant?._id || b?.data?.tenantId;
                return typeof id === "string" ? id : undefined;
            },
        },
        rateLimit: {
            strategy: "fixed-window",
            prefix: "workspace-invite",
            limit: 20,
            windowMs: 3_600_000,
            keyBy: ["userTenantId"],
        },
    },
);
