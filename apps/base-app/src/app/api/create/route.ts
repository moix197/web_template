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
import { broadcastRealtimeEvent } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import {
    runConfigActions,
    executeSideEffects,
} from "@moix197/helpers/src/addValuesFromConfig";
import {
    checkIfItemExistsOnDb,
    type GetDataFromDbProps,
} from "@moix197/db/server/crud";
import { ObjectId } from "mongodb";
import { runAccessMirroringHook } from "@moix197/helpers/src/accessMirroringHooks";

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

    // Get tenant ID for webhook broadcasting
    const webhookTenantId =
        body?.activeTenant?._id ||
        userTenant?.tenantId?._id ||
        userTenant?.tenantId?.toString?.() ||
        tenantId?.tenantId;

    // Broadcast callback for hook-created items
    const broadcastCallback = async (args: {
        category: string;
        itemId: string;
        item: any;
        tenantId: string;
    }) => {
        // Use secure broadcast for hook-created items
        const hookCategoryConfig = activeTenantConfigs[args.category];
        const scopeField = hookCategoryConfig?.data?.scopeField;

        // If category has scopeField (user-scoped), broadcast to single user
        if (scopeField && args.item?.[scopeField]) {
            await broadcastRealtimeEvent({
                event: "category:itemCreated",
                category: args.category,
                itemId: args.itemId,
                item: args.item,
                tenantId: args.tenantId || webhookTenantId || "",
                targetUserTenantId: args.item[scopeField],
            });
        } else {
            // Use secure broadcast for tenant-wide items (notification only)
            await secureBroadcast({
                event: "category:itemCreated",
                category: args.category,
                itemId: args.itemId,
                tenantId: args.tenantId || webhookTenantId || "",
            });
        }
    };

    const beforeNewResult = await runConfigActions({
        config: categoryConfig?.beforeNew,
        values: { ...validatedValues, ...tenantId },
        user: {
            ...userToken,
            userTenant: { ...((userTenant && userTenant) || {}) },
        },
        getCb: checkIfItemExistsOnDb as any,
        models: basicModels,
        broadcastCb: broadcastCallback,
        getConfigByCategoryCb: (category: string, industry?: string) => {
            const configs = getConfigByCategory(
                industry || userTenant?.tenantId?.industry
            );
            return configs[category];
        },
    });
    const finalValues = beforeNewResult.resultValues;
    const beforeNewSideEffects = beforeNewResult.sideEffects;

    const modelKey = categoryConfig?.data?.model;

    // Pre-generate the _id for the main operation so related items can reference it
    const preGeneratedId = new ObjectId();
    const finalValuesWithId = { ...finalValues, _id: preGeneratedId };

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

    const afterNewResult = await runConfigActions({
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
        broadcastCb: broadcastCallback,
        getConfigByCategoryCb: (category: string, industry?: string) => {
            const configs = getConfigByCategory(
                industry || userTenant?.tenantId?.industry
            );
            return configs[category];
        },
    });

    const insertedItem = afterNewResult.resultValues;
    const afterNewSideEffects = afterNewResult.sideEffects;

    // Execute side effects AFTER successful transaction
    // Combine beforeNew and afterNew side effects
    const allSideEffects = [...beforeNewSideEffects, ...afterNewSideEffects];
    if (allSideEffects.length > 0) {
        await executeSideEffects(allSideEffects, {
            itemData: insertedItem,
            user: {
                ...userToken,
                userTenant: { ...((userTenant && userTenant) || {}) },
            },
            models: basicModels,
            broadcastCb: broadcastCallback,
        });
    }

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

    // Broadcast realtime event for main item only
    // Hook-created items are broadcast automatically via broadcastCallback
    // Check if category has user-scoped broadcast
    const scopeField = categoryConfig?.data?.scopeField;

    // If category has scopeField (user-scoped), broadcast to single user
    if (scopeField && insertedItem?.[scopeField]) {
        await broadcastRealtimeEvent({
            event: "category:itemCreated",
            category: body.category,
            itemId: insertedItem._id?.toString() || "",
            item: insertedItem,
            tenantId: webhookTenantId || "",
            targetUserTenantId: insertedItem[scopeField],
        });
    } else {
        // Use secure broadcast for tenant-wide items (notification only)
        await secureBroadcast({
            event: "category:itemCreated",
            category: body.category,
            itemId: insertedItem._id?.toString() || "",
            tenantId: webhookTenantId || "",
        });
    }

    return {
        message: `New ${body.category} item created successfully`,
        value: insertedItem,
    };
}

export const POST = apiHandler({ POST: create });
