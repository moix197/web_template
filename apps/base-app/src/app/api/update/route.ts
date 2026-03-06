import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { updateItemFromDb, addItemToDb, addItemsWithTransaction, checkIfItemExistsOnDb } from "@moix197/db/server";
import { getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole } from "@moix197/web_auth";
import { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { broadcastRealtimeEvent, assertTenantActive } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { runConfigActions, executeSideEffects } from "@moix197/helpers/server";
import { runAccessMirroringHook } from "@moix197/helpers/src/accessMirroringHooks";

const REALTIME_URL = process.env.REALTIME_URL!; // e.g. http://127.0.0.1:4001
const WS_SECRET = process.env.WS_SECRET!;

async function updateDataRoute(req: Request): Promise<any> {
    const body = await req.json();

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

    assertTenantActive(userTenant, body.category, ["tenants", "users", "userTenants"]);

    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry
    );
    const cfgForCat = activeTenantConfigs[body.category];

    const modelKey = cfgForCat?.data?.model;

    // Fetch existing item for membership check AND/OR scope extraction
    const needsItem =
        cfgForCat?.requireMembershipToUpdate ||
        cfgForCat?.data?.scope === "related";

    let currentItem: any = null;
    let itemScope: string | undefined = undefined;

    if (needsItem) {
        currentItem = await checkIfItemExistsOnDb({
            category: body.category,
            data: { _id: body.id },
            models: basicModels,
            modelKey,
        });

        // Extract scope for scope-based permissions
        itemScope = currentItem?.scope;
    }

    // Check membership requirement before allowing any field updates
    if (cfgForCat?.requireMembershipToUpdate) {
        // Check if user has permission to update (membership or bypass)
        const hasPermission = await checkUpdatePermission({
            userId: userTenant._id,
            category: body.category,
            itemId: body.id,
            tenantId: userTenant.tenantId._id,
            models: basicModels,
            item: currentItem,
            userRole: userTenant.role,
            industry: userTenant.tenantId.industry,
        });

        if (!hasPermission) {
            // User has no membership and is not owner - deny all field updates
            return {
                err: true,
                message: "You need to be assigned to this item to make updates",
            };
        }
    }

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
            parentCategory: itemScope, // ← For scope-based permissions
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

    // Get tenant ID for webhook broadcasting
    const webhookTenantId =
        body?.activeTenant?._id ||
        userTenant?.tenantId?._id ||
        userTenant?.tenantId?.toString?.();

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

    const beforeUpdateResult = await runConfigActions({
        config: cfgForCat?.forms?.update?.beforeUpdate,
        values: { ...validatedValues, tenantId: userTenant?.tenantId?._id },
        changedFields,
        user: {
            ...userToken,
            userTenant: { ...((userTenant && userTenant) || {}) },
        },
        getCb: checkIfItemExistsOnDb as any,
        models: basicModels,
        broadcastCb: broadcastCallback,
    });
    const finalValues = beforeUpdateResult.resultValues;
    const beforeUpdateSideEffects = beforeUpdateResult.sideEffects;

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

    // Run afterUpdate hooks
    let afterUpdateSideEffects: any[] = [];
    if (cfgForCat?.forms?.update?.afterUpdate) {
        // Get updated document with all fields for hooks
        const updatedDoc = await checkIfItemExistsOnDb({
            category: body.category,
            data: { _id: body.id },
            models: basicModels,
            modelKey,
        });

        if (updatedDoc) {
            // Operation callback for afterUpdate hooks (insert + update support)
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
                    return await addItemToDb(args);
                }
            };

            const afterUpdateResult = await runConfigActions({
                config: cfgForCat.forms.update.afterUpdate,
                values: updatedDoc,
                changedFields, // Pass changed fields for triggerFields check
                user: {
                    ...userToken,
                    userTenant: { ...((userTenant && userTenant) || {}) },
                },
                cb: operationCallback,
                transactionCb: (operations) =>
                    addItemsWithTransaction({ operations, models: basicModels }),
                getCb: checkIfItemExistsOnDb as any,
                models: basicModels,
                broadcastCb: broadcastCallback,
            });
            afterUpdateSideEffects = afterUpdateResult.sideEffects;

            // Execute side effects AFTER successful update
            const allSideEffects = [
                ...beforeUpdateSideEffects,
                ...afterUpdateSideEffects,
            ];
            if (allSideEffects.length > 0) {
                await executeSideEffects(allSideEffects, {
                    itemData: updatedDoc,
                    changedFields,
                    user: {
                        ...userToken,
                        userTenant: { ...((userTenant && userTenant) || {}) },
                    },
                    models: basicModels,
                    broadcastCb: broadcastCallback,
                });
            }
        }
    }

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
                    const parentCategory =
                        updatedDoc[triggerConfig.parentField];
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

                                // Broadcasting is now handled by broadcastCallback passed to runConfigActions

                                return inserted;
                            }
                        };

                        // Run the configured hooks
                        const parentHooksResult = await runConfigActions({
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
                            broadcastCb: broadcastCallback,
                        });

                        // Execute side effects from parent hooks
                        if (parentHooksResult.sideEffects.length > 0) {
                            await executeSideEffects(
                                parentHooksResult.sideEffects,
                                {
                                    itemData: updatedDoc,
                                    user: {
                                        ...userToken,
                                        userTenant: {
                                            ...((userTenant && userTenant) ||
                                                {}),
                                        },
                                    },
                                    models: basicModels,
                                    broadcastCb: broadcastCallback,
                                }
                            );
                        }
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

    // Check if category has user-scoped broadcast
    const scopeField = cfgForCat?.data?.scopeField;

    // If category has scopeField (user-scoped), broadcast to single user with data
    if (scopeField) {
        // Fetch updated document to get scope field value
        const updatedDoc = await checkIfItemExistsOnDb({
            category: body.category,
            data: { _id: body.id },
            models: basicModels,
            modelKey,
        });

        if (updatedDoc?.[scopeField]) {
            await broadcastRealtimeEvent({
                event: "category:itemUpdated",
                category: body.category,
                itemId: body.id,
                tenantId: tenantId || "",
                patch: validatedValues,
                targetUserTenantId: updatedDoc[scopeField],
            });
        }
    } else {
        // Use secure broadcast for tenant-wide items (notification only)
        await secureBroadcast({
            event: "category:itemUpdated",
            category: body.category,
            itemId: body.id,
            tenantId: tenantId || "",
        });
    }

    return {
        message: `${body.category} item UPDATED successfully`,
        //value: insertItem,
    };
}

export const POST = apiHandler({ POST: updateDataRoute });
