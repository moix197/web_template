import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import {
    addItemToDb,
    addItemsWithTransaction,
    updateItemFromDb,
} from "@moix197/db";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole } from "@moix197/web_auth";
import { runConfigActions } from "@moix197/helpers";
import {
    checkIfItemExistsOnDb,
    type GetDataFromDbProps,
} from "@moix197/db/server/crud";
import { ObjectId } from "mongodb";
import { runAccessMirroringHook } from "@moix197/helpers/src/accessMirroringHooks";

const REALTIME_URL = process.env.REALTIME_URL!; // e.g. http://127.0.0.1:4001
const WS_SECRET = process.env.WS_SECRET!;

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

async function create(req: Request): Promise<CreateResponse> {
    const body = (await req.json()) as CreateRequestBody;
    const tenantIdObj: { tenantId?: string } = {};

    const skippedCategories = ["tenants", "users", "userTenants"];

    const activeTenantId = body?.activeTenant?._id ?? body?.data?.tenantId;
    if (activeTenantId) {
        tenantIdObj.tenantId = activeTenantId as string;
    }
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user", "viewer"],
        requiredPermissions:
            body?.category == "tenants" ? [] : [`${body?.category}:create`],
        models: basicModels,
        action: "create",
        category: "userTenants",
        data: { ...tenantIdObj },
        secret: process.env.NEXTAUTH_SECRET!,
        populate: {
            path: "tenantId",
        },
    });

    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry || null
    );

    const tenantId =
        body.category !== "tenants" && body.category !== "usertenants"
            ? tenantIdObj
            : {};

    const categoryConfig = activeTenantConfigs[body?.category];

    const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: activeTenantConfigs,
        category: body.category,
        values: body.data,
        validFields: categoryConfig?.forms?.["new"],
    });

    const finalValues = await runConfigActions({
        config: categoryConfig?.beforeNew,
        values: { ...validatedValues, ...tenantId },
        user: {
            ...userToken,
            userTenant: { ...((userTenant && userTenant) || {}) },
        },
        getCb: checkIfItemExistsOnDb as any,
        models: basicModels,
    });

    const modelKey = categoryConfig?.data?.model;

    // Pre-generate the _id for the main operation so related items can reference it
    const preGeneratedId = new ObjectId();
    const finalValuesWithId = { ...finalValues, _id: preGeneratedId };
    console.log("---------------------------------");
    console.log("finalValues", finalValues);
    console.log("userTenant", userTenant);
    console.log("---------------------------------");

    // Wrapper function to handle both insert and update operations
    const operationCallback = async (args: any) => {
        if (args.isUpdate) {
            // For update operations, use updateItemFromDb
            const { category, data, models, filter } = args;
            const modelKey = args.modelKey || category;
            const itemId = filter._id;

            return await updateItemFromDb({
                id: itemId.toString(),
                category,
                data,
                models,
                modelKey,
            });
        } else {
            // For insert operations, use addItemToDb
            return await addItemToDb(args);
        }
    };

    // Execute all operations atomically - main project + afterNew hooks

    const resultValues = await runConfigActions({
        config: categoryConfig?.afterNew,
        values: finalValuesWithId,
        user: {
            ...userToken,
            userTenant: { ...((userTenant && userTenant) || {}) },
        },
        cb: operationCallback,
        transactionCb: (operations) =>
            addItemsWithTransaction({ operations, models: basicModels }),
        getCb: checkIfItemExistsOnDb as any,
        models: basicModels,
        mainOperation: {
            type: "insert",
            category: body.category,
            data: finalValuesWithId,
            modelKey,
        },
    });

    const insertedItem = resultValues;

    // Run access mirroring hook after successful creation
    try {
        await runAccessMirroringHook(
            "create",
            insertedItem,
            body.category,
            categoryConfig,
            basicModels,
            undefined,
            undefined,
            activeTenantConfigs // Pass all configs for membership mirroring
        );
    } catch (error) {
        console.error(
            `Failed to run access mirroring hook for ${body.category}:`,
            error
        );
        // Don't fail the request if mirroring fails
    }

    // Get the tenant ID for webhook broadcasting
    const webhookTenantId =
        body?.activeTenant?._id ||
        userTenant?.tenantId?._id ||
        userTenant?.tenantId?.toString?.() ||
        tenantId?.tenantId; // Use existing tenantId object

    // Tell the realtime server to fan out a "create" event
    const resp = await fetch(`${REALTIME_URL}/broadcast`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-ws-secret": WS_SECRET,
        },
        body: JSON.stringify({
            tenantId: webhookTenantId,
            event: "category:itemCreated",
            payload: {
                tenantId: webhookTenantId,
                category: body.category,
                id: insertedItem._id?.toString(), // The newly created item ID
                item: insertedItem, // Full created item data
                createdAt: new Date().toISOString(),
            },
        }),
    });

    if (!resp.ok) {
        const text = await resp.text().catch(() => "");
        console.error("[RT] broadcast failed:", resp.status, text);
    }

    return {
        message: `New ${body.category} item created successfully`,
        value: insertedItem,
    };
}

export const POST = apiHandler({ POST: create });
