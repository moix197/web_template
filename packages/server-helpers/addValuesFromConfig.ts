import dynamic from "next/dynamic";
import {
    checkIfMongooseObjAndReturnIt,
    generateInviteToken,
    getByPath,
    setNestedValue,
    slugify,
    interpolateString,
    isTransitionAllowed,
    isCurrencySupportedByAccount,
} from "@moix197/helpers";
import { runMembershipChangeGuard } from "./src/membershipGuard";
import { runRateLimitHook } from "./src/rateLimitHook";

// ---------- types ----------
type Condition = {
    path: string; // e.g., "userTenant.tenantId.isSystem"
    equals?: any; // value to match
    exists?: boolean; // check if value exists (truthy)
};

// ---------- helper functions ----------
/**
 * Checks if a value is considered "empty" for condition evaluation
 * Same logic as validation isValueEmpty() to maintain consistency
 *
 * Empty values:
 * - undefined (field not present)
 * - null (explicitly cleared)
 * - "" (empty string)
 * - [] (empty array)
 */
function isValueEmpty(value: any): boolean {
    return (
        value === undefined ||
        value === null ||
        value === "" ||
        (Array.isArray(value) && value.length === 0)
    );
}

// ---------- rule functions (simple, pure) ----------
type RuleFn = (args: {
    workingValues: Record<string, unknown>; // the object we're basing values on
    valueToUse?: string; // source field (when needed)
    params?: Record<string, unknown>; // extra params, e.g. { days: 30 }
    user?: any; // optional user context
}) => unknown;

const ruleFunctions: Record<string, RuleFn> = {
    slug: ({ workingValues, valueToUse }) => {
        if (!valueToUse) return undefined;
        const source = workingValues[valueToUse];
        if (typeof source !== "string") return undefined;
        return slugify(source);
    },

    futureDate: ({ params }) => {
        const days = typeof params?.days === "number" ? params.days : 7;
        const d = new Date();
        d.setDate(d.getDate() + days);
        return d;
    },

    tokenHash: () => {
        const tokenValues = generateInviteToken();
        return tokenValues;
    },

    userId: ({ user }) => user?.id,

    dateToYearMonthString: ({ workingValues, valueToUse }) => {
        if (!valueToUse) return undefined;
        const source = workingValues[valueToUse];
        if (!source) return undefined;

        let date: Date;
        if (source instanceof Date) {
            date = source;
        } else if (typeof source === "string") {
            date = new Date(source);
        } else {
            return undefined;
        }

        if (isNaN(date.getTime())) return undefined;

        // Use UTC methods to avoid timezone shifts for date-only values
        const year = date.getUTCFullYear();
        const month = String(date.getUTCMonth() + 1).padStart(2, "0");
        return `${year}-${month}`;
    },

    appendText: ({ workingValues, valueToUse, params }) => {
        if (!valueToUse) return undefined;
        const source = workingValues[valueToUse];
        if (typeof source !== "string") return undefined;
        const appendValue = params?.appendValue || "";
        return source + appendValue;
    },

    now: () => new Date(),

    // add more configs here as you need them…
};

// Helper function to calculate end time from start time and duration in hours
function calculateEndTime(
    startAt: Date | string,
    hours: number,
): Date | undefined {
    if (!startAt || typeof hours !== "number") return undefined;

    const start = startAt instanceof Date ? startAt : new Date(startAt);
    if (isNaN(start.getTime())) return undefined;

    const ms = hours * 60 * 60 * 1000;
    return new Date(start.getTime() + ms);
}

// Helper function to batch enrich array fields with database data
async function batchEnrichArrayField(
    workingValues: Record<string, unknown>,
    arrayField: string,
    matchKey: string,
    collectionName: string,
    valuesToUse: Array<{ key: string; value: string }>,
    getCb: (args: any) => Promise<any>,
    models: any,
): Promise<void> {
    const arrayData = workingValues[arrayField];
    if (!Array.isArray(arrayData) || arrayData.length === 0) {
        return;
    }

    // Extract unique IDs from the array items
    const uniqueIds = [
        ...new Set(
            arrayData.map((item) => item[matchKey]).filter((id) => id), // Remove undefined/null values
        ),
    ];

    if (uniqueIds.length === 0) {
        return;
    }

    // Batch fetch records for all IDs
    const fetchedRecords = new Map();

    for (const id of uniqueIds) {
        try {
            const result = await getCb({
                category: fetchedRecords,
                data: { _id: id },
                models,
                skipNotFound: true,
            });
            if (result) {
                fetchedRecords.set(id.toString(), result);
            }
        } catch (error) {
            console.warn(
                `Failed to fetch ${collectionName} record for ID ${id}:`,
                error,
            );
        }
    }

    // Enrich each array item with the fetched data
    for (const arrayItem of arrayData) {
        const itemId = arrayItem[matchKey];
        if (!itemId) continue;

        const record = fetchedRecords.get(itemId.toString());
        if (!record) continue;

        // Apply each value mapping to the array item
        for (const valueMapping of valuesToUse) {
            const resolvedValue = getByPath(record, valueMapping.value);
            if (resolvedValue !== undefined) {
                // Use setNestedValue to support dot notation in key
                setNestedValue(arrayItem, valueMapping.key, resolvedValue);
            }
        }
    }
}

// ---------- one builder to rule them all ----------
/**
 * Builds a payload object from:
 * - insertedItemValues: take values from workingValues (supports nested paths)
 * - userValues:         take values from user context
 * - staticValues:       assign literals
 * - modifiedValues:     run ruleFunctions and assign results
 *
 * Works for both beforeNew and afterNew:
 *  - beforeNew: pass workingValues = validated values
 *  - afterNew:  pass workingValues = inserted item (so "_id" exists)
 */
async function buildValuesFromConfig(
    ruleConfig: {
        insertedItemValues?: Record<string, any>;
        userValues?: Record<string, any>;
        staticValues?: Record<string, any>;
        fromDbValues?: Array<{
            name: string;
            data?: Record<string, any>;
            dynamicData?: Array<{ key: string; value: string }>;
            skipNotFound?: boolean;
            // Array enrichment support
            arrayField?: string; // Target array field to enrich (e.g., "assignees")
            matchKey?: string; // Field in array items to match against (e.g., "subjectId")
            batchLookup?: boolean; // Enable batch processing for efficiency
            valuesToUse: Array<{
                key: string;
                value: string;
            }>;
        }>;
        modifiedValues?: Array<{
            name: string;
            rule: string;
            valueToUse?: string;
            fallbackValueToUse?: string;
            params?: Record<string, unknown>;
        }>;
    },
    workingValues: Record<string, unknown>,
    user?: any,
    getCb?: (args: any) => Promise<any>,
    models?: any,
) {
    //TODO remove models from here after injecting it into the DB package
    const output: Record<string, unknown> = {};

    // 1) from workingValues (inserted or pre-insert) — supports nested paths for both keys and values
    if (ruleConfig.insertedItemValues) {
        for (const [fieldName, mapping] of Object.entries(
            ruleConfig.insertedItemValues,
        )) {
            const resolved =
                typeof mapping === "string"
                    ? mapping.includes("{")
                        ? interpolateString(mapping, workingValues)
                        : getByPath(workingValues, mapping)
                    : mapping;

            if (resolved !== undefined) {
                // Use setNestedValue to support dot notation in fieldName
                setNestedValue(output, fieldName, resolved);
            }
        }
    }

    // 2) from user context (supports nested paths for both keys and values)
    if (ruleConfig.userValues) {
        for (const [fieldName, mapping] of Object.entries(
            ruleConfig.userValues,
        )) {
            const resolved =
                typeof mapping === "string"
                    ? getByPath(user, mapping)
                    : mapping;
            if (resolved !== undefined) {
                // Use setNestedValue to support dot notation in fieldName
                setNestedValue(output, fieldName, resolved);
            }
        }
    }

    // 3) static literals
    if (ruleConfig.staticValues) {
        for (const [fieldName, literal] of Object.entries(
            ruleConfig.staticValues,
        )) {
            output[fieldName] = literal;
        }
    }

    // 4) modified values via rule functions
    if (ruleConfig.modifiedValues?.length) {
        for (const modified of ruleConfig.modifiedValues) {
            const run = ruleFunctions[modified.rule];
            if (!run) continue;
            let computed = run({
                workingValues,
                valueToUse: modified.valueToUse,
                params: modified.params,
                user,
            });
            if (computed === undefined && modified.fallbackValueToUse) {
                computed = run({
                    workingValues,
                    valueToUse: modified.fallbackValueToUse,
                    params: modified.params,
                    user,
                });
            }
            if (computed !== undefined) {
                output[modified.name] = computed;
            }
        }
    }

    if (ruleConfig.fromDbValues?.length) {
        if (!getCb) {
            console.warn(
                "[buildValuesFromConfig] getCb required for fromDbValues, skipping",
            );
            return output;
        }

        for (const item of ruleConfig.fromDbValues) {
            // Check if this is array enrichment mode
            if (item.arrayField && item.matchKey) {
                // Array enrichment: enrich an array field with database data
                // First, ensure the array field is copied to output
                if (
                    workingValues[item.arrayField] &&
                    !output[item.arrayField]
                ) {
                    output[item.arrayField] = JSON.parse(
                        JSON.stringify(workingValues[item.arrayField]),
                    );
                }
                // Then enrich the array in output

                await batchEnrichArrayField(
                    output,
                    item.arrayField,
                    item.matchKey,
                    item.name,
                    item.valuesToUse,
                    getCb,
                    models,
                );
            } else {
                // Original single record lookup mode (unchanged for backward compatibility)
                const tempData = item?.data || {};
                if (item?.dynamicData) {
                    for (const dataitem of item.dynamicData) {
                        tempData[dataitem?.key] =
                            output[dataitem?.value] ?? workingValues[dataitem?.value];
                    }
                }

                // Support dynamic category names like "{scope}" using interpolateString
                const categoryName = item.name.includes("{")
                    ? interpolateString(item.name, { ...workingValues, ...output })
                    : item.name;

                const result = await getCb({
                    category: categoryName,
                    data: tempData,
                    models,
                    skipNotFound: item?.skipNotFound || false,
                });
                if (result) {
                    for (const value of item.valuesToUse) {
                        const resolvedValue = getByPath(result, value?.value);
                        if (resolvedValue !== undefined) {
                            // Use setNestedValue to support dot notation in key
                            setNestedValue(output, value?.key, resolvedValue);
                        }
                    }
                }
            }
        }
    }

    return output;
}

/**
 * `disconnectRealtimeUser` hook: `by: "userId"` drops every socket of the user
 * (ban / deletion), `by: "userTenantId"` the sockets of one membership. The id
 * is read from the committed item at `field` (default `_id`).
 */
async function runDisconnectRealtimeUserSideEffect(
    sideEffect: { by?: unknown; field: string },
    itemData: Record<string, any> | null | undefined,
): Promise<void> {
    const id: string = getByPath(itemData ?? {}, sideEffect.field)?.toString?.() ?? "";
    const { disconnectRealtimeUser } = await import("@moix197/helpers");
    if (sideEffect.by === "userId") {
        await disconnectRealtimeUser({ userId: id });
    } else if (sideEffect.by === "userTenantId") {
        await disconnectRealtimeUser({ userTenantId: id });
    } else {
        console.warn("[executeSideEffects] 'disconnectRealtimeUser' skipped: unknown 'by'");
    }
}

/**
 * Execute collected side effects after successful database transaction
 * Side effects include emails, notifications (via broadcast), and websocket refetch broadcasts
 *
 * @param sideEffects - Array of collected side effects from hooks
 * @param context - Execution context containing itemData, user, models, etc.
 */
async function executeSideEffects(
    sideEffects: any[],
    context: {
        itemData: Record<string, any>;
        changedFields?: string[];
        user?: any;
        models?: any;
        broadcastCb?: (args: {
            category: string;
            itemId: string;
            item: any;
            tenantId: string;
        }) => Promise<void>;
    },
): Promise<void> {
    const { itemData, changedFields, user, models, broadcastCb } = context;

    for (const sideEffect of sideEffects) {
        try {
            if (sideEffect.type === "sendEmail") {
                // Import and execute email hook
                const { handleEmailHook } =
                    await import("@moix197/mailer/server");

                // Resolve subject/body from {en,es} objects or pass through
                // plain strings unchanged (backward-compatible).
                // resolveTenantLocaleById never throws — "en" fallback is
                // guaranteed internally on not-found or DB error.
                const tenantId =
                    itemData.tenantId?.toString?.() ||
                    user?.userTenant?.tenantId?._id?.toString() ||
                    user?.userTenant?.tenantId?.toString() ||
                    "";
                const { localizeFieldsForTenant } = await import(
                    "./src/localizeFieldsForTenant"
                );
                const { getDataFromDb } = await import("@moix197/db/server");
                const localizedEmail = await localizeFieldsForTenant(
                    sideEffect.email,
                    ["subject", "body"],
                    tenantId,
                    { getDataFromDb, models },
                );

                await handleEmailHook({
                    recipients: sideEffect.recipients,
                    email: localizedEmail,
                    sendingStrategy: sideEffect.sendingStrategy,
                    condition: sideEffect.condition,
                    triggerFields: sideEffect.triggerFields,
                    itemData,
                    changedFields,
                    user,
                    models,
                });

                console.log(`[executeSideEffects] Email sent successfully`);
            } else if (sideEffect.type === "broadcastRefetch") {
                // Import and execute broadcast
                const { broadcastRealtimeEvent } =
                    await import("@moix197/helpers");

                // Extract scope and userId from itemData for user-specific broadcasts
                const scope = getByPath(itemData, "scope");
                const userId = getByPath(itemData, "userId");

                // Determine tenant ID
                const tenantId =
                    itemData.tenantId?.toString?.() ||
                    itemData.tenantId ||
                    user?.userTenant?.tenantId?._id?.toString?.() ||
                    user?.userTenant?.tenantId ||
                    "";

                if (scope && userId) {
                    // User-specific broadcast (membership deletions)
                    await broadcastRealtimeEvent({
                        event: "scope:refetch",
                        category: scope,
                        tenantId,
                        targetUserTenantId: userId.toString(),
                    });

                    console.log(
                        `[executeSideEffects] Broadcast refetch for scope: ${scope} to user: ${userId}`,
                    );
                } else if (sideEffect.category) {
                    // Tenant-wide broadcast (visibility changes)
                    await broadcastRealtimeEvent({
                        event: "scope:refetch",
                        category: sideEffect.category,
                        tenantId,
                    });

                    console.log(
                        `[executeSideEffects] Broadcast tenant-wide refetch for category: ${sideEffect.category}`,
                    );
                } else {
                    console.warn(
                        "[executeSideEffects] 'broadcastRefetch' skipped: neither (scope + userId) nor category found",
                    );
                }
            } else if (sideEffect.type === "broadcast") {
                // Deferred broadcast for hook-created items (fires after transaction commits)
                if (broadcastCb) {
                    await broadcastCb({
                        category: sideEffect.category,
                        itemId: sideEffect.itemId,
                        item: sideEffect.item,
                        tenantId: sideEffect.tenantId,
                    });
                }
            } else if (sideEffect.type === "broadcastUpdate") {
                // Deferred broadcast for hook-updated items (fires after transaction commits)
                if (broadcastCb) {
                    // Fetch the updated document to broadcast current state
                    const { checkIfItemExistsOnDb } =
                        await import("@moix197/db/server");
                    const updatedDoc = await checkIfItemExistsOnDb({
                        category: sideEffect.category,
                        data: sideEffect.filter,
                        models,
                        modelKey: sideEffect.modelKey,
                    });

                    if (updatedDoc) {
                        const tenantId =
                            updatedDoc.tenantId?.toString?.() ||
                            updatedDoc.tenantId ||
                            itemData.tenantId?.toString?.() ||
                            itemData.tenantId ||
                            "";

                        await broadcastCb({
                            category: sideEffect.category,
                            itemId: updatedDoc._id?.toString() || "",
                            item: updatedDoc,
                            tenantId: tenantId as string,
                        });
                    }
                }
            } else if (sideEffect.type === "disconnectRealtimeUser") {
                await runDisconnectRealtimeUserSideEffect(sideEffect, itemData);
            } else if (sideEffect.type === "scheduleJob") {
                const { QueueManager } = await import("@moix197/queue/server");

                const queueNameResolved = sideEffect.queueName;

                await QueueManager.addJob(
                    queueNameResolved,
                    sideEffect.jobName,
                    sideEffect.resolvedData,
                    {
                        jobId: sideEffect.jobId,
                        delay: sideEffect.delay,
                        priority: sideEffect.priority,
                    },
                );

                console.log(
                    `[executeSideEffects] Scheduled job ${sideEffect.jobName} on queue ${queueNameResolved}${sideEffect.jobId ? ` (jobId: ${sideEffect.jobId})` : ""}`,
                );
            } else if (sideEffect.type === "sendNotification") {
                // Queue notification job for async processing (data is committed by now)
                const { QueueManager } = await import("@moix197/queue/server");

                const jobPayload = {
                    itemData: { ...itemData },
                    hookConfig: {
                        recipients: sideEffect.recipients,
                        notification: sideEffect.notification,
                        fromDbValues: sideEffect.fromDbValues,
                    },
                    userContext: {
                        senderId: user?.userTenant?._id?.toString(),
                        senderDisplay: user?.userTenant?.display
                            ? {
                                  name: user.userTenant.display.name,
                                  email: user.userTenant.display.email,
                              }
                            : null,
                        tenantId: (
                            user?.userTenant?.tenantId?._id ??
                            user?.userTenant?.tenantId
                        )?.toString(),
                    },
                };

                if (QueueManager.isInitialized()) {
                    await QueueManager.addJob(
                        "notifications",
                        "SEND_NOTIFICATION",
                        jobPayload,
                    );
                    console.log(
                        "[executeSideEffects] Notification job queued",
                    );
                } else {
                    // Fallback: run inline when Redis/workers unavailable (dev without Redis)
                    const { processNotificationJob } = await import(
                        "./src/workers/notificationWorker"
                    );
                    const { checkIfItemExistsOnDb, addItemToDb } =
                        await import("@moix197/db/server");

                    await processNotificationJob(jobPayload, {
                        models,
                        addItemToDb,
                        checkIfItemExistsOnDb,
                    });
                }
            }
        } catch (error) {
            console.error(
                `[executeSideEffects] Error executing ${sideEffect.type} side effect:`,
                error,
            );
            // Don't fail the main operation if side effect fails
            // Side effects are isolated from the main transaction
        }
    }
}

async function runConfigActions(options: {
    config: any[] | undefined;
    values: Record<string, unknown>;
    changedFields?: string[];
    user?: any;
    cb?: (args: {
        category: string;
        data: Record<string, unknown>;
        models: any;
        session?: any;
        [key: string]: any;
    }) => Promise<any>;
    transactionCb?: (operations: any[], session?: any) => Promise<any>;
    getCb: (args: any) => Promise<any>;
    models?: any;
    mainOperation?: {
        type: "insert";
        category: string;
        data: any;
        modelKey?: string;
    };
    broadcastCb?: (args: {
        category: string;
        itemId: string;
        item: any;
        tenantId: string;
    }) => Promise<void>;
    executionDepth?: number; // Track recursion depth for nested hooks
    getConfigByCategoryCb?: (category: string, industry?: string) => any; // Get config for recursive hooks
    session?: any; // External MongoDB session for atomic transactions
}) {
    const {
        config,
        values,
        changedFields,
        user,
        cb,
        transactionCb,
        getCb,
        models,
        mainOperation,
        broadcastCb,
        executionDepth,
        getConfigByCategoryCb,
        session,
    } = options;

    const resultValues: Record<string, unknown> =
        checkIfMongooseObjAndReturnIt(values);

    // Two-tier read strategy:
    // committedReadCb — reads existing committed data (fromDbValues, notifications, etc.)
    // constraintReadCb — constraint guards that must see in-flight writes (duplicate check, status transition)
    const committedReadCb = getCb;
    const constraintReadCb = session
        ? (args: any) => getCb({ ...args, session })
        : getCb;

    // Safety check: prevent infinite recursion
    const depth = executionDepth || 0;
    if (depth > 3) {
        throw new Error(
            `Maximum hook execution depth exceeded (limit: 3 levels). This prevents infinite recursion in hook chains.`,
        );
    }

    if (!Array.isArray(config) || config.length === 0) {
        // If no config but we have a main operation, execute it
        if (mainOperation && cb) {
            const result = await cb({
                category: mainOperation.category,
                data: mainOperation.data,
                models,
            });
            return { resultValues: result || resultValues, sideEffects: [] };
        }
        return { resultValues, sideEffects: [] };
    }

    // First pass: handle addValue operations and collect database operations
    const dbOperations = [];
    const sideEffects: any[] = []; // Collect side effects to execute AFTER transaction

    // Add main operation as first operation if provided
    if (mainOperation) {
        dbOperations.push({
            type: mainOperation.type,
            category: mainOperation.category,
            data: mainOperation.data,
            modelKey: mainOperation.modelKey,
            isMainOperation: true,
        });
    }

    for (const modType of config) {
        if (!modType?.type) continue;

        // Check condition if present (universal conditional logic)
        if (modType.condition) {
            // Check resultValues first (for data fields like "scope", "status")
            // Then fall back to user (for user fields like "userTenant.role")
            const actualValue =
                getByPath(resultValues, modType.condition.path) ??
                getByPath(user, modType.condition.path);

            let conditionMet = false;

            // Support different condition operators
            if ("equals" in modType.condition) {
                conditionMet = actualValue === modType.condition.equals;
            } else if ("exists" in modType.condition) {
                // Check if value exists (not empty)
                // Uses isValueEmpty to exclude undefined, null, "", and []
                const valueExists = !isValueEmpty(actualValue);
                conditionMet = modType.condition.exists
                    ? valueExists
                    : !valueExists;
            }

            if (!conditionMet) continue; // Skip this entire config block
        }

        // Check if this hook should run based on changed fields
        if (modType.triggerFields && changedFields) {
            const shouldRun = modType.triggerFields.some((field: string) =>
                changedFields.includes(field),
            );

            if (!shouldRun) continue; // Skip this hook
        }

        // sendNotification is deferred to post-commit side-effects.
        // Skip buildValuesFromConfig entirely — fromDbValues lookups
        // can't see uncommitted data inside a transaction.
        if (modType?.type === "sendNotification") {
            sideEffects.push({
                type: "sendNotification",
                recipients: modType.recipients,
                notification: modType.notification,
                fromDbValues: modType.fromDbValues,
            });
            continue;
        }

        // Post-commit only: sockets must not drop for a write that rolls back.
        if (modType?.type === "disconnectRealtimeUser") {
            sideEffects.push({
                type: "disconnectRealtimeUser",
                by: modType.by,
                field: modType.field ?? "_id",
            });
            continue;
        }

        // Build the values this config wants to apply/create
        const computed = await buildValuesFromConfig(
            modType,
            resultValues,
            user,
            committedReadCb,
            models,
        );

        // Merge computed values into resultValues for ALL hook types
        // This makes enriched data (from fromDbValues, etc.) available everywhere
        if (typeof computed === "object" && !Array.isArray(computed)) {
            Object.assign(resultValues, computed);
        }

        if (modType?.type === "addValue") {
            // Already merged above, just continue
            continue;
        }

        if (modType?.type === "newItem") {
            if (!cb || !models) {
                console.warn(
                    "[runConfigActions] 'newItem' skipped: cb/models not provided.",
                );
                continue;
            }
            if (typeof computed === "object" && !Array.isArray(computed)) {
                // Pre-resolve insertedItemValues that reference the main operation
                let finalData = { ...computed };

                if (modType.insertedItemValues) {
                    Object.entries(modType.insertedItemValues).forEach(
                        ([key, value]) => {
                            if (value === "_id" && mainOperation) {
                                // Reference to main operation's _id - use the pre-generated ID
                                finalData[key] = resultValues._id;
                            } else if (
                                typeof value === "string" &&
                                value.startsWith("_")
                            ) {
                                // Reference to some field from resultValues
                                const fieldName = value.substring(1);
                                if (resultValues[fieldName] !== undefined) {
                                    finalData[key] = resultValues[fieldName];
                                }
                            } else if (typeof value === "string") {
                                // Direct lookup from resultValues (supports dot paths)
                                const resolved = getByPath(resultValues, value);
                                if (resolved !== undefined) {
                                    finalData[key] = resolved;
                                }
                            }
                        },
                    );
                }

                dbOperations.push({
                    type: "insert",
                    category: modType.category,
                    data: finalData,
                    modelKey: modType.modelKey,
                    originalConfig: modType,
                });
            }
            continue;
        }

        if (modType?.type === "newItemsFromArray") {
            if (!getCb || !cb || !models) {
                console.warn(
                    "[runConfigActions] 'newItemsFromArray' skipped: getCb/cb/models not provided.",
                );
                continue;
            }

            // 1. Resolve sourceFromDb — fetch the source document and extract the array
            const src = modType.sourceFromDb;
            if (!src?.name || !src?.arrayField) {
                console.warn(
                    "[runConfigActions] 'newItemsFromArray' skipped: sourceFromDb.name or arrayField missing.",
                );
                continue;
            }

            const fetchFilter: Record<string, unknown> = {};
            if (src.dynamicData) {
                for (const dd of src.dynamicData) {
                    fetchFilter[dd.key] =
                        resultValues[dd.value] ?? values[dd.value];
                }
            }

            const sourceDoc = await committedReadCb({
                category: src.name,
                data: fetchFilter,
                models,
                skipNotFound: true,
            });

            if (!sourceDoc) {
                console.warn(
                    `[runConfigActions] 'newItemsFromArray' skipped: source document not found in '${src.name}'.`,
                );
                continue;
            }

            const sourceArray = sourceDoc[src.arrayField];
            if (!Array.isArray(sourceArray) || sourceArray.length === 0) {
                // Empty array — nothing to create, not an error
                continue;
            }

            // 2. Iterate array entries, respecting repeatByField
            for (const entry of sourceArray) {
                const repeatCount =
                    modType.repeatByField && typeof entry[modType.repeatByField] === "number"
                        ? entry[modType.repeatByField]
                        : 1;

                for (let i = 0; i < repeatCount; i++) {
                    // 3. Build values: staticValues + insertedItemValues + arrayEntryValues + modifiedValues
                    const itemData: Record<string, unknown> = {};

                    // staticValues — literal values
                    if (modType.staticValues) {
                        Object.assign(itemData, modType.staticValues);
                    }

                    // insertedItemValues — resolved from parent resultValues
                    if (modType.insertedItemValues) {
                        for (const [fieldName, mapping] of Object.entries(
                            modType.insertedItemValues,
                        )) {
                            if (typeof mapping === "string") {
                                const resolved = getByPath(resultValues, mapping);
                                if (resolved !== undefined) {
                                    setNestedValue(itemData, fieldName, resolved);
                                }
                            }
                        }
                    }

                    // arrayEntryValues — resolved from the current array entry
                    if (modType.arrayEntryValues) {
                        for (const [fieldName, mapping] of Object.entries(
                            modType.arrayEntryValues,
                        )) {
                            if (typeof mapping === "string") {
                                const resolved = getByPath(entry, mapping);
                                if (resolved !== undefined) {
                                    setNestedValue(itemData, fieldName, resolved);
                                }
                            }
                        }
                    }

                    // modifiedValues — computed via ruleFunctions (e.g., "now")
                    if (modType.modifiedValues?.length) {
                        for (const modified of modType.modifiedValues) {
                            const run = ruleFunctions[modified.rule];
                            if (!run) continue;
                            const computed = run({
                                workingValues: itemData,
                                valueToUse: modified.valueToUse,
                                params: modified.params,
                                user,
                            });
                            if (computed !== undefined) {
                                itemData[modified.name] = computed;
                            }
                        }
                    }

                    dbOperations.push({
                        type: "insert",
                        category: modType.category,
                        data: itemData,
                        modelKey: modType.modelKey,
                        originalConfig: modType,
                    });
                }
            }
            continue;
        }

        if (modType?.type === "updateItem") {
            if (!cb || !models) {
                console.warn(
                    "[runConfigActions] 'updateItem' skipped: cb/models not provided.",
                );
                continue;
            }

            // Pre-resolve update data and insertedItemValues
            let updateData = { ...computed };

            // Add static values
            if (modType.staticValues) {
                Object.assign(updateData, modType.staticValues);
            }

            // Resolve insertedItemValues references
            if (modType.insertedItemValues) {
                Object.entries(modType.insertedItemValues).forEach(
                    ([key, value]) => {
                        if (value === "_id" && mainOperation) {
                            updateData[key] = resultValues._id;
                        } else if (
                            typeof value === "string" &&
                            value.endsWith("Id")
                        ) {
                            // This will be resolved later from transaction results
                            updateData[key] = { _placeholder: value };
                        } else if (typeof value === "string") {
                            // Direct lookup from resultValues (supports dot paths)
                            const resolved = getByPath(resultValues, value);
                            if (resolved !== undefined) {
                                updateData[key] = resolved;
                            }
                        }
                    },
                );
            }

            const esto = modType.filter
                ? Object.fromEntries(
                      Object.entries(modType.filter).map(([key, value]) => [
                          key,
                          typeof value === "string"
                              ? getByPath(resultValues, value)
                              : value,
                      ]),
                  )
                : modType.itemId === "_id"
                  ? { _id: resultValues._id }
                  : { _id: modType.itemId };

            dbOperations.push({
                type: "update",
                category: modType.category,
                filter: modType.filter
                    ? Object.fromEntries(
                          Object.entries(modType.filter).map(([key, value]) => [
                              key,
                              typeof value === "string"
                                  ? getByPath(resultValues, value)
                                  : value,
                          ]),
                      )
                    : modType.itemId === "_id"
                      ? { _id: resultValues._id }
                      : { _id: modType.itemId },
                update: updateData,
                modelKey: modType.modelKey,
                originalConfig: modType,
            });

            continue;
        }

        if (modType?.type === "customActionNewItem") {
            if (!cb || !models) {
                console.warn(
                    "[runConfigActions] 'customActionNewItem' skipped: cb/models not provided.",
                );
                continue;
            }

            // Get hook configuration from customActionHooks
            const hookConfig = modType.hookConfig;

            if (!hookConfig || !hookConfig.valuesToUseForNewItem) {
                console.warn(
                    "[runConfigActions] 'customActionNewItem' skipped: hookConfig or valuesToUseForNewItem not provided.",
                );
                continue;
            }

            // Convert config format to buildValuesFromConfig format (stays DRY!)
            const { convertCustomActionConfig } =
                await import("@moix197/helpers");
            const { insertedItemValues, staticValues } =
                convertCustomActionConfig(
                    hookConfig.valuesToUseForNewItem,
                    resultValues, // parent data (e.g., wedding)
                    resultValues, // item data (e.g., segment)
                );

            // Reuse existing buildValuesFromConfig infrastructure!
            const newItemData = await buildValuesFromConfig(
                {
                    insertedItemValues,
                    staticValues,
                    userValues: { tenantId: "userTenant.tenantId" },
                },
                resultValues,
                user,
                committedReadCb,
                models,
            );

            // Add to database operations for atomic execution
            dbOperations.push({
                type: "insert",
                category: hookConfig.targetCategory,
                data: newItemData,
                modelKey: hookConfig.targetCategory,
            });

            continue;
        }


        if (modType?.type === "sendEmail") {
            if (!models) {
                console.warn(
                    "[runConfigActions] 'sendEmail' skipped: models not provided.",
                );
                continue;
            }

            // COLLECT email side effect instead of executing immediately
            sideEffects.push({
                type: "sendEmail",
                recipients: modType.recipients,
                email: modType.email,
                sendingStrategy: modType.sendingStrategy,
                condition: modType.condition,
                triggerFields: modType.triggerFields,
            });
            continue;
        }

        if (modType?.type === "validateItemsLimit") {
            if (!models) {
                console.warn(
                    "[runConfigActions] 'validateItemsLimit' skipped: models not provided.",
                );
                continue;
            }

            const maxItems = modType.maxItems || 5;
            const scopeFields = modType.scopeFields || [];

            // Build filter for counting existing items
            const countFilter: Record<string, any> = {};
            for (const field of scopeFields) {
                const value = resultValues[field] || getByPath(user, field);
                if (value) {
                    countFilter[field] = value;
                }
            }

            try {
                // Count existing documents in the category
                const category = resultValues.category || modType.category;
                const model = models[category];

                if (!model) {
                    console.warn(
                        `[runConfigActions] 'validateItemsLimit' skipped: model not found for category ${category}`,
                    );
                    continue;
                }

                let countQuery = model.countDocuments(countFilter);
                if (session) countQuery = countQuery.session(session);
                const count = await countQuery;

                if (count >= maxItems) {
                    throw new Error(
                        `Maximum of ${maxItems} items allowed. Please delete an existing item to create a new one.`,
                    );
                }
            } catch (error) {
                if (error instanceof Error) {
                    throw error; // Re-throw the error to prevent item creation
                }
                console.error(
                    "[runConfigActions] Error validating items limit:",
                    error,
                );
                throw new Error("Failed to validate item limit");
            }
            continue;
        }

        if (modType?.type === "preventDuplicateCreate") {
            if (!getCb || !models) {
                console.warn(
                    "[runConfigActions] 'preventDuplicateCreate' skipped: getCb/models not provided.",
                );
                continue;
            }

            const category = modType.category;
            const matchFields = modType.matchFields || {};
            const errorMessage =
                modType.errorMessage || `A duplicate record already exists`;

            // Build filter for checking existence
            const checkFilter: Record<string, any> = {};
            for (const [dbField, valuePath] of Object.entries(matchFields)) {
                // Support getting values from resultValues, user context, or static values
                let value;
                if (typeof valuePath === "string") {
                    if (
                        valuePath.startsWith("userTenant.") ||
                        valuePath.startsWith("user.")
                    ) {
                        value = getByPath(user, valuePath);
                    } else {
                        // Try resultValues first, then fall back to static value
                        value = getByPath(resultValues, valuePath) ?? valuePath;
                    }
                } else {
                    value = valuePath;
                }

                if (value !== undefined) {
                    checkFilter[dbField] = value;
                }
            }

            try {
                const existing = await constraintReadCb({
                    category,
                    data: checkFilter,
                    models,
                    skipNotFound: true, // Don't throw if not found
                });

                if (existing) {
                    throw new Error(errorMessage);
                }
            } catch (error) {
                if (error instanceof Error) {
                    throw error; // Re-throw to prevent item creation
                }
                console.error(
                    "[runConfigActions] Error checking for duplicates:",
                    error,
                );
                throw new Error("Failed to check for duplicates");
            }
            continue;
        }

        if (modType?.type === "rateLimit") { await runRateLimitHook(modType, user); continue; }

        if (modType?.type === "validateStatusTransition") {
            if (!getCb || !models) {
                console.warn(
                    "[runConfigActions] 'validateStatusTransition' skipped: getCb/models not provided.",
                );
                continue;
            }

            const newStatus = resultValues[modType.field || "status"];
            if (!newStatus) continue;

            // Build filter to fetch current document
            const lookupFilter: Record<string, any> = {};
            if (modType.lookupFilter) {
                for (const [key, valuePath] of Object.entries(
                    modType.lookupFilter,
                )) {
                    if (typeof valuePath === "string") {
                        lookupFilter[key] =
                            getByPath(resultValues, valuePath) ?? valuePath;
                    } else {
                        lookupFilter[key] = valuePath;
                    }
                }
            } else {
                lookupFilter._id = resultValues._id;
            }

            const currentDoc = await constraintReadCb({
                category: modType.category,
                data: lookupFilter,
                models,
                skipNotFound: true,
            });

            if (!currentDoc) {
                throw new Error("Document not found for status transition validation.");
            }

            const currentStatus = currentDoc[modType.field || "status"];

            if (!isTransitionAllowed(modType.allowedTransitions || {}, currentStatus as string, newStatus as string)) {
                const errorMessage =
                    modType.errorMessage ||
                    `Status transition from "${currentStatus}" to "${newStatus}" is not allowed.`;
                throw new Error(errorMessage);
            }

            continue;
        }

        if (modType?.type === "validateMembershipChange") {
            await runMembershipChangeGuard({
                operation: modType.operation === "delete" ? "delete" : "update",
                values: resultValues,
                user,
                getCb: constraintReadCb,
                models,
                session,
            });
            continue;
        }

        if (modType?.type === "validateProviderCurrencyConstraint") {
            const provider = resultValues.provider as string | undefined;
            const currencies = resultValues.supportedCurrencies as
                | string[]
                | undefined;
            if (provider && Array.isArray(currencies) && currencies.length > 0) {
                const invalid = currencies.filter(
                    (c) =>
                        // blank supportedCurrencies forces the PROVIDER_CURRENCY_DEFAULTS path so we validate against the provider's real capability, not the user-submitted list
                        !isCurrencySupportedByAccount(
                            { provider, supportedCurrencies: [] },
                            c,
                        ),
                );
                if (invalid.length > 0) {
                    throw new Error(
                        `Provider "${provider}" does not support currencies: ${invalid.join(", ")}. MercadoPago only supports ARS.`,
                    );
                }
            }
            continue;
        }

        if (modType?.type === "atomicVersionCreate") {
            if (!models) {
                console.warn(
                    "[runConfigActions] 'atomicVersionCreate' skipped: models not provided.",
                );
                continue;
            }

            const maxVersions = modType.maxVersions || 20;
            const currentVersion = resultValues.currentVersion;

            if (
                typeof currentVersion === "number" &&
                currentVersion >= maxVersions
            ) {
                throw new Error(
                    `Maximum of ${maxVersions} versions reached. Cannot create more revisions.`,
                );
            }

            // Collect as a db operation — the aggregation pipeline update
            // will be executed using the model directly
            const modelKey = modType.modelKey || modType.category;
            const model = models[modelKey];

            if (!model) {
                console.warn(
                    `[runConfigActions] 'atomicVersionCreate' skipped: model not found for ${modelKey}`,
                );
                continue;
            }

            const docId = resultValues._id;

            await model.findOneAndUpdate(
                { _id: docId },
                [
                    {
                        $set: {
                            currentVersion: { $add: ["$currentVersion", 1] },
                        },
                    },
                    {
                        $set: {
                            versions: {
                                $concatArrays: [
                                    "$versions",
                                    [
                                        {
                                            version: {
                                                $add: [
                                                    "$currentVersion",
                                                    1,
                                                ],
                                            },
                                            status: "draft",
                                            createdAt: "$$NOW",
                                        },
                                    ],
                                ],
                            },
                        },
                    },
                ],
                session ? { session } : undefined,
            );

            // Update resultValues to reflect the new version
            const newVersion =
                typeof currentVersion === "number" ? currentVersion + 1 : 2;
            resultValues.currentVersion = newVersion;

            continue;
        }

        if (modType?.type === "ensureSingleDefault") {
            if (!models) {
                console.warn(
                    "[runConfigActions] 'ensureSingleDefault' skipped: models not provided.",
                );
                continue;
            }

            // Only run if setting isDefault to true
            if (resultValues.isDefault !== true) {
                continue;
            }

            const scopeFields = modType.scopeFields || [];

            // Build filter for finding existing default
            const defaultFilter: Record<string, any> = { isDefault: true };
            for (const field of scopeFields) {
                const value = resultValues[field] || getByPath(user, field);
                if (value) {
                    defaultFilter[field] = value;
                }
            }

            try {
                const category = resultValues.category || modType.category;
                const model = models[category];

                if (!model) {
                    console.warn(
                        `[runConfigActions] 'ensureSingleDefault' skipped: model not found for category ${category}`,
                    );
                    continue;
                }

                // Unset existing default
                await model.updateMany(
                    defaultFilter,
                    { isDefault: false },
                    session ? { session } : undefined,
                );

                console.log(
                    `[runConfigActions] Unset existing default for ${category} with filter:`,
                    defaultFilter,
                );
            } catch (error) {
                console.error(
                    "[runConfigActions] Error ensuring single default:",
                    error,
                );
                // Don't fail the main operation if this fails
            }
            continue;
        }

        if (modType?.type === "broadcastRefetch") {
            if (!broadcastCb) {
                console.warn(
                    "[runConfigActions] 'broadcastRefetch' skipped: broadcastCb not provided.",
                );
                continue;
            }

            // COLLECT broadcast side effect instead of executing immediately
            sideEffects.push({
                type: "broadcastRefetch",
                category: modType.category,
            });
            continue;
        }

        if (modType?.type === "scheduleJob") {
            const resolvedJobData = await buildValuesFromConfig(
                modType.data || {},
                resultValues,
                user,
                committedReadCb,
                models,
            );

            const resolvedJobId = modType.jobId
                ? interpolateString(modType.jobId, resultValues)
                : undefined;

            sideEffects.push({
                type: "scheduleJob",
                queueName: modType.queueName,
                jobName: modType.jobName,
                jobId: resolvedJobId,
                delay: modType.delay,
                priority: modType.priority,
                resolvedData: resolvedJobData,
            });
            continue;
        }
    }

    // Execute database operations
    if (dbOperations.length === 0) {
        return { resultValues, sideEffects };
    }

    // If there are multiple operations OR we have a main operation, use transaction; otherwise, use existing single-item approach
    if ((dbOperations.length > 1 || mainOperation) && transactionCb) {
        // Separate insert and update operations
        const insertOps = dbOperations.filter((op) => op.type === "insert");
        const updateOps = dbOperations.filter((op) => op.type === "update");

        // Execute insert operations first to get IDs (touch-point 1: pass session)
        let insertResults = [];
        if (insertOps.length > 0) {
            insertResults = await transactionCb(insertOps, session);
        }

        // Create a map of results for reference resolution
        const resultMap = new Map();
        let mainOperationResult = null;

        insertResults.forEach((result: any, index: number) => {
            const operation = insertOps[index];
            resultMap.set(`${operation.category}Id`, result.id);

            // Store main operation result for return value
            if (operation.isMainOperation) {
                mainOperationResult = result.data;
                // Also map the main operation ID for cross-references
                resultMap.set("_id", result.id);
            }
        });

        // Defer broadcast side-effects for inserted items (fires after transaction commits)
        for (let index = 0; index < insertResults.length; index++) {
            const result = insertResults[index];
            const operation = insertOps[index];

            // Skip main operation - it's broadcast separately in the route
            if (operation.isMainOperation) continue;

            const tenantId =
                result.data?.tenantId?.toString?.() ||
                result.data?.tenantId ||
                values.tenantId?.toString?.() ||
                values.tenantId ||
                "";

            sideEffects.push({
                type: "broadcast",
                category: operation.category,
                itemId:
                    result.id?.toString() ||
                    result.data?._id?.toString() ||
                    "",
                item: result.data,
                tenantId: tenantId as string,
            });
        }

        // Trigger afterNew hooks recursively for items with triggerAfterHooks flag
        if (getConfigByCategoryCb) {
            for (let index = 0; index < insertResults.length; index++) {
                const result = insertResults[index];
                const operation = insertOps[index];

                // Check if this operation should trigger afterNew hooks
                if (operation.originalConfig?.triggerAfterHooks) {
                    try {
                        // Get user's industry for config lookup
                        const userIndustry =
                            user?.userTenant?.tenantId?.industry;
                        const targetConfig = getConfigByCategoryCb(
                            operation.category,
                            userIndustry,
                        );

                        if (targetConfig?.afterNew) {
                            // Recursively execute the target item's afterNew hooks
                            // Thread session + capture return to bubble side-effects
                            const recursiveResult = await runConfigActions({
                                config: targetConfig.afterNew,
                                values: result.data,
                                user,
                                cb,
                                getCb,
                                transactionCb,
                                broadcastCb,
                                models,
                                executionDepth: depth + 1,
                                getConfigByCategoryCb,
                                session,
                            });
                            sideEffects.push(...(recursiveResult.sideEffects || []));
                        }
                    } catch (error) {
                        console.error(
                            `[runConfigActions] Failed to execute afterNew hooks for ${operation.category}:`,
                            error,
                        );
                        // Re-throw to rollback the entire transaction
                        throw error;
                    }
                }
            }
        }

        // If we have a main operation, update resultValues with its result
        if (mainOperationResult) {
            Object.assign(resultValues, mainOperationResult);
        }

        // Execute update operations with resolved references
        for (const operation of updateOps) {
            const updateData = { ...operation.update };

            // Resolve any placeholder values from insert operation results
            Object.keys(updateData).forEach((key) => {
                const value = updateData[key];
                if (
                    value &&
                    typeof value === "object" &&
                    "_placeholder" in value
                ) {
                    const placeholderValue = (value as any)._placeholder;
                    if (resultMap.has(placeholderValue)) {
                        updateData[key] = resultMap.get(placeholderValue);
                    }
                }
            });

            // Execute the update (touch-point 2: pass session)
            await (cb as any)({
                category: operation.category,
                data: updateData,
                models,
                isUpdate: true,
                filter: operation.filter,
                session,
            });
        }

        // Defer broadcast side-effects for updated items (fires after transaction commits)
        for (let index = 0; index < updateOps.length; index++) {
            const operation = updateOps[index];

            // Skip main operation - it's broadcast separately in the route
            if (operation.isMainOperation) continue;

            sideEffects.push({
                type: "broadcastUpdate",
                category: operation.category,
                filter: operation.filter,
                modelKey: operation.modelKey || operation.category,
            });
        }
    } else {
        // Single operation or no transaction support - use existing approach
        for (const operation of dbOperations) {
            if (!cb) {
                console.error(
                    "[runConfigActions] cb required for database operations",
                );
                continue;
            }

            if (operation.type === "insert") {
                // Touch-point 4: pass session to single-op cb
                const result = await cb({
                    category: operation.category,
                    data: operation.data,
                    models,
                    session,
                });

                // Defer broadcast side-effect for insert
                if (!operation.isMainOperation) {
                    const tenantId =
                        result?.tenantId?.toString?.() ||
                        result?.tenantId ||
                        values.tenantId?.toString?.() ||
                        values.tenantId ||
                        "";

                    sideEffects.push({
                        type: "broadcast",
                        category: operation.category,
                        itemId: result?._id?.toString() || "",
                        item: result,
                        tenantId: tenantId as string,
                    });
                }
            } else if (operation.type === "update") {
                const updateData = { ...operation.update };
                if ("staticValues" in operation && operation.staticValues) {
                    Object.assign(updateData, operation.staticValues);
                }

                // Touch-point 4: pass session to single-op cb
                await (cb as any)({
                    category: operation.category,
                    data: updateData,
                    models,
                    isUpdate: true,
                    filter: operation.filter,
                    session,
                });

                // Defer broadcast side-effect for update
                if (!operation.isMainOperation) {
                    sideEffects.push({
                        type: "broadcastUpdate",
                        category: operation.category,
                        filter: operation.filter,
                        modelKey: operation.modelKey || operation.category,
                    });
                }
            }
        }
    }

    return { resultValues, sideEffects };
}

/**
 * Runs hooks declared on fieldList/arrayList sections inside a form config.
 * Wraps runConfigActions — no changes to the hook engine itself.
 *
 * Must be called BEFORE convertArraysToDotNotation so items are still arrays.
 * Mutates `values` in-place via Object.assign on each array item.
 */
async function runFieldListHooks(options: {
    values: Record<string, any>;
    cfgForCat: any;
    formName: string;
    hookName: string;
    tenantId: string;
    getCb: (args: any) => Promise<any>;
    models: any;
}): Promise<void> {
    const { values, cfgForCat, formName, hookName, tenantId, getCb, models } =
        options;

    const form = cfgForCat?.forms?.[formName];
    if (!form) return;

    // Collect sections from both fieldList and arrayList
    const sections = [
        ...(form.fieldList || []),
        ...(form.arrayList || []),
    ];

    for (const section of sections) {
        const hooks = section[hookName];
        if (!hooks || !Array.isArray(hooks) || hooks.length === 0) continue;

        const items = values[section.name];
        if (!Array.isArray(items) || items.length === 0) continue;

        for (let i = 0; i < items.length; i++) {
            const item = items[i];

            // Skip items with no field changes (only _id)
            const fieldKeys = Object.keys(item).filter((k) => k !== "_id");
            if (fieldKeys.length === 0) continue;

            // Inject tenantId for fromDbValues lookups
            item.tenantId = tenantId;

            const { resultValues } = await runConfigActions({
                config: hooks,
                values: item,
                changedFields: fieldKeys,
                getCb,
                models,
            });

            // Merge back, removing the injected tenantId
            const { tenantId: _removed, ...enriched } = resultValues as Record<
                string,
                any
            >;
            Object.assign(items[i], enriched);
        }
    }
}

export {
    buildValuesFromConfig,
    runConfigActions,
    runFieldListHooks,
    executeSideEffects,
    interpolateString,
};
