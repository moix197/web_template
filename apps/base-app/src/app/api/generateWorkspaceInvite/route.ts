import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { addItemToDb, checkIfItemExistsOnDb, getDataFromDb, findOneAndUpdateInDb } from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";
import { buildOptionsResolver } from "@/data/roles/utils";
import { generateInviteToken } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { runConfigActions, runFieldListHooks } from "@moix197/helpers/server";
import { sendWorkspaceInviteEmail, buildInviteEmailContent } from "@moix197/mailer";

interface CreateRequestBody {
    category: string;
    data: Record<string, unknown>;
    activeTenant?: { _id?: string };
}

interface CreateResponse {
    err?: boolean;
    message: string;
    value: {
        _id?: string;
        [key: string]: unknown;
    };
}

async function create(): Promise<CreateResponse> {
    const ctx = getRequestContext();
    const body = ctx.body as CreateRequestBody;
    const userToken = ctx.userToken as any;
    const { userTenant } = ctx;
    const tenantIdObj = {
        tenantId: (body?.activeTenant?._id || body?.data?.tenantId) as string,
    };

    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry,
    );

    const tenantId =
        body.category !== "tenants" && body.category !== "usertenants"
            ? tenantIdObj
            : {};

    const categoryConfig = activeTenantConfigs["invites"];

    const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: activeTenantConfigs,
        category: body.category,
        values: body.data,
        validFields: categoryConfig?.forms?.create.values,
        resolveOptions: buildOptionsResolver(userTenant?.tenantId?.industry),
    });

    await runFieldListHooks({
        values: validatedValues,
        cfgForCat: categoryConfig,
        formName: "create",
        hookName: "beforeNew",
        tenantId: userTenant?.tenantId?._id,
        getCb: checkIfItemExistsOnDb as any,
        models: basicModels,
    });

    const result = await runConfigActions({
        config: categoryConfig?.beforeNew,
        values: { ...validatedValues, ...tenantId },
        user: {
            ...userToken,
            userTenant: { ...((userTenant && userTenant) || {}) },
        },
        getCb: checkIfItemExistsOnDb as any,
        models: basicModels,
    });

    const finalValues = result.resultValues;

    // Guard 1: Check if invited user is already a tenant member
    const existingMember = await getDataFromDb({
        category: "userTenants",
        data: { tenantId: finalValues.tenantId, "display.email": finalValues.account },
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

    const { token, tokenHash } = generateInviteToken();
    finalValues.tokenHash = tokenHash;

    const approveUrl = `${process.env.BASE_URL}/dashboard/acceptinvite?tenantId=${finalValues.tenantId}&token=${token}`;
    const { subject: inviteSubject, body: inviteBody } = buildInviteEmailContent(
        userTenant?.tenantId,
        approveUrl,
    );

    const email = await sendWorkspaceInviteEmail({
        to: finalValues.account as string,
        workspaceName: userTenant?.tenantId?.name || "Workspace",
        approveUrl,
        subject: inviteSubject,
        body: inviteBody,
    });

    if (!email?.messageId)
        throw new UserFacingError({ key: "errors.invitationSendFailed", statusCode: 502 });

    const insertedItem = await addItemToDb({
        category: body.category,
        data: finalValues,
        models: basicModels,
    });

    await secureBroadcast({
        event: "category:itemCreated",
        category: body.category,
        itemId: insertedItem._id?.toString() || "",
        tenantId: (finalValues.tenantId as string) || "",
    });

    //TODO RETURN TOKEN AND JOIN CLAIM URL
    return {
        message: serverT("success.itemCreated", { category: body.category }),
        value: insertedItem,
    };
}

export const POST = apiHandler(
    { POST: create },
    {
        auth: {
            action: "create",
            systemRoles: ["owner", "user"],
            tenantRolesFrom: (ctx) => {
                const b = ctx.body as CreateRequestBody | null;
                return b?.category === "tenant" ? [] : ["owner"];
            },
            tenantIdFrom: (ctx) => {
                const b = ctx.body as CreateRequestBody | null;
                return (
                    b?.activeTenant?._id ||
                    (b?.data?.tenantId as string | undefined)
                );
            },
        },
        rateLimit: {
            strategy: "fixed-window",
            limit: 20,
            windowMs: 3_600_000,
            keyBy: ["userTenantId"],
        },
    },
);
