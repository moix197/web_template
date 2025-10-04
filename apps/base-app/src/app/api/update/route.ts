import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { updateItemFromDb, addItemToDb } from "@moix197/db";
import { getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole } from "@moix197/web_auth";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { runConfigActions, broadcastRealtimeEvent } from "@moix197/helpers";
import { checkIfItemExistsOnDb } from "@moix197/db/server/crud";
import { runAccessMirroringHook } from "@moix197/helpers/src/accessMirroringHooks";

const REALTIME_URL = process.env.REALTIME_URL!; // e.g. http://127.0.0.1:4001
const WS_SECRET = process.env.WS_SECRET!;

async function updateDataRoute(req: Request): Promise<any> {
    const body = await req.json();

    console.log("-------------------------");
    console.log("body", body);
    console.log("-------------------------");
    const { userTenant, userToken } = await requireUserWithRole({
        req,
        action: "update",
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: [`${body.category}:update`],
        category: "userTenants",
        data: { tenantId: body?.activeTenant?._id },
        populate: {
            path: "tenantId",
        },
    });

    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry
    );
    const cfgForCat = activeTenantConfigs[body.category];
    const allowed = allowedFieldsForAction(
        cfgForCat,
        "update",
        {
            tenantRole: userTenant?.role,
            systemRole: userToken?.role,
        },
        {
            categoryName: body.category,
            industry: userTenant?.tenantId?.industry,
            tenantRoleKey: userTenant?.role,
        }
    );

    const allDefs = cfgForCat?.forms?.update?.values ?? [];
    const filteredDefs = allDefs.filter((f: any) => allowed.has(f.name));

    const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: activeTenantConfigs,
        category: body.category,
        values: body.data,
        validFields: filteredDefs,
        valueType: "update",
    });

    const changedFields = Object.keys(body.data);

    const finalValues = await runConfigActions({
        config: cfgForCat?.forms?.update?.beforeUpdate,
        values: { ...validatedValues, tenantId: userTenant?.tenantId?._id },
        changedFields,
        user: {
            ...userToken,
            userTenant: { ...((userTenant && userTenant) || {}) },
        },
        getCb: checkIfItemExistsOnDb as any,
        models: basicModels,
    });

    const modelKey = cfgForCat?.data?.model;

    // Get the old document before updating for membership cleanup
    const oldDoc = await checkIfItemExistsOnDb({
        category: body.category,
        data: { _id: body.id },
        models: basicModels,
        modelKey,
    });

    await updateItemFromDb({
        id: body.id,
        category: body.category,
        data: finalValues,
        models: basicModels,
        modelKey,
    });

    // Run access mirroring hook after successful update
    try {
        // Get the updated document for mirroring
        const updatedDoc = await checkIfItemExistsOnDb({
            category: body.category,
            data: { _id: body.id },
            models: basicModels,
            modelKey,
        });

        if (updatedDoc) {
            await runAccessMirroringHook(
                "update",
                updatedDoc,
                body.category,
                cfgForCat,
                basicModels,
                Object.keys(validatedValues), // Pass changed fields
                oldDoc, // Pass old document for cleanup
                activeTenantConfigs // Pass all configs for membership mirroring
            );
        }
    } catch (error) {
        console.error(
            `Failed to run access mirroring hook for ${body.category}:`,
            error
        );
        // Don't fail the request if mirroring fails
    }

    // Check for triggerParentHooks configuration
    try {
        const triggerConfig = cfgForCat?.forms?.update?.triggerParentHooks;

        if (triggerConfig && changedFields.includes(triggerConfig.when.field)) {
            const updatedDoc = await checkIfItemExistsOnDb({
                category: body.category,
                data: { _id: body.id },
                models: basicModels,
                modelKey,
            });

            if (updatedDoc) {
                const fieldValue = updatedDoc[triggerConfig.when.field];

                if (fieldValue === triggerConfig.when.equals) {
                    // Get parent config
                    const parentCategory = updatedDoc[triggerConfig.parentField];
                    const parentConfig = activeTenantConfigs[parentCategory];

                    // Find this category in parent's related items
                    const relatedConfig =
                        parentConfig?.forms?.update?.related?.find(
                            (r: any) => r.name === body.category
                        );

                    // Execute the specified hook
                    const hookToRun = relatedConfig?.[triggerConfig.hookName];

                    if (hookToRun?.hooks) {
                        // Operation callback for executing hooks
                        const operationCallback = async (args: any) => {
                            if (args.isUpdate) {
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
                                const inserted = await addItemToDb(args);

                                // Trigger access mirroring for items created via hooks
                                try {
                                    const hookCategoryConfig =
                                        activeTenantConfigs[args.category];
                                    await runAccessMirroringHook(
                                        "create",
                                        inserted,
                                        args.category,
                                        hookCategoryConfig,
                                        basicModels,
                                        undefined,
                                        undefined,
                                        activeTenantConfigs
                                    );
                                } catch (error) {
                                    console.error(
                                        `Failed to run access mirroring for hook-created ${args.category}:`,
                                        error
                                    );
                                }

                                // Broadcast realtime event for hook-created items
                                const webhookTenantId =
                                    inserted.tenantId?.toString?.() ||
                                    inserted.tenantId ||
                                    userTenant?.tenantId?._id ||
                                    userTenant?.tenantId?.toString?.();

                                await broadcastRealtimeEvent({
                                    event: "category:itemCreated",
                                    category: args.category,
                                    itemId: inserted._id?.toString() || "",
                                    item: inserted,
                                    tenantId: webhookTenantId || "",
                                });

                                return inserted;
                            }
                        };

                        // Run the configured hooks
                        await runConfigActions({
                            config: hookToRun.hooks,
                            values: updatedDoc,
                            user: {
                                ...userToken,
                                userTenant: {
                                    ...((userTenant && userTenant) || {}),
                                },
                            },
                            cb: operationCallback,
                            getCb: checkIfItemExistsOnDb as any,
                            models: basicModels,
                        });
                    }
                }
            }
        }
    } catch (error) {
        console.error(
            `Failed to run parent hooks for ${body.category}:`,
            error
        );
        // Don't fail the request if parent hooks fail
    }

    const tenantId =
        body?.activeTenant?._id ||
        userTenant?.tenantId?._id ||
        userTenant?.tenantId?.toString?.(); // pick whichever is present

    // Broadcast realtime event
    await broadcastRealtimeEvent({
        event: "category:itemUpdated",
        category: body.category,
        itemId: body.id,
        tenantId: tenantId || "",
        patch: validatedValues,
    });

    return {
        message: `${body.category} item UPDATED successfully`,
        //value: insertItem,
    };
}

export const POST = apiHandler({ POST: updateDataRoute });
