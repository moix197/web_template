import dynamic from "next/dynamic";
import {
    checkIfMongooseObjAndReturnIt,
    generateInviteToken,
    setNestedValue,
    slugify,
    interpolateString,
    isTransitionAllowed,
    isCurrencySupportedByAccount,
    type ConfigKeyValuePath,
    type ConfigLiteralMap,
    type DataRecord,
    type IdLike,
    type FieldListSection,
    type HookAction,
    type HookActionOfType,
    type HookCondition,
    type HookValueBuilders,
} from "@moix197/helpers";
// Pure helpers by file path (not the barrel): route tests mock "@moix197/helpers".
import { asIndexable, callToString, readProperty } from "@moix197/helpers/src/propertyAccess";
import { isRecord } from "@moix197/helpers/src/configHelpers/readFormFields";
import { getByPathStrict } from "@moix197/helpers/src/utils";
import { isHookConditionMet, isHookValueEmpty } from "@moix197/helpers/src/hookCondition";
import {
    getSystemDefaultPlanId,
    getSystemTenantId,
    type ClientSession,
    type Filter,
    type TransactionStepResult,
} from "@moix197/db/server";
import { runMembershipChangeGuard } from "./src/membershipGuard";
import { resolveHookFilter } from "./src/routeHelpers";
import { runRateLimitHook } from "./src/rateLimitHook";
import { runEnsureSingleDefault } from "./src/ensureSingleDefault";
import { scopeFilterToTenant } from "@moix197/helpers/src/filterParser";
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";
import { buildTenantPinnedRead, type HookRead, type HookReadInput } from "./src/tenantPinnedRead";
import { buildLookupFilter } from "./src/lookupFilter";
import { readEmailLinkValues } from "./src/emailLinkValues";
import type {
    BroadcastRefetchSideEffect,
    BroadcastSideEffect,
    BroadcastUpdateSideEffect,
    DisconnectRealtimeUserSideEffect,
    HookBroadcast,
    HookConfigLookup,
    HookDbModels,
    HookModelRegistry,
    HookSideEffect,
    HookTransactionWrite,
    HookUserContext,
    HookWrite,
    ScheduleJobSideEffect,
    SendEmailSideEffect,
    SendNotificationSideEffect,
} from "./src/hookEngineTypes";
import {
    assertModelMethod,
    callOptionalToString,
    callToStringIfPresent,
    readMembershipIndustry,
} from "./src/untypedAccess";

// ---------- rule functions (simple, pure) ----------
type RuleFn = (args: {
    workingValues: Record<string, unknown>; // the object we're basing values on
    valueToUse?: string; // source field (when needed)
    params?: Readonly<Record<string, unknown>>; // extra params, e.g. { days: 30 }
    user?: HookUserContext; // optional user context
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

    // Read per run, never at module load: the ids may be resolved by the bootstrap after import.
    systemTenantId: () => getSystemTenantId(),
    systemDefaultPlanId: () => getSystemDefaultPlanId(),

    // add more configs here as you need them…
};

/** One `modifiedValues` entry as the rule runner reads it (every `ModifiedValue` member fits). */
interface ModifiedValueEntry {
    readonly name: string;
    readonly rule: string;
    readonly valueToUse?: string;
    readonly fallbackValueToUse?: string;
    readonly params?: Readonly<Record<string, unknown>>;
}

/** One `fromDbValues` entry as the builder reads it (lookup or array enrichment). */
interface FromDbEntry {
    readonly name: string;
    readonly data?: ConfigLiteralMap;
    readonly dynamicData?: readonly ConfigKeyValuePath[];
    readonly skipNotFound?: boolean;
    // Array enrichment support
    readonly arrayField?: string; // Target array field to enrich (e.g., "assignees")
    readonly matchKey?: string; // Field in array items to match against (e.g., "subjectId")
    readonly batchLookup?: boolean; // Enable batch processing for efficiency
    readonly valuesToUse: readonly ConfigKeyValuePath[];
}

/**
 * What `buildValuesFromConfig` reads: the value builders of a hook action (any
 * action may be passed whole), or a built mapping (`customActionNewItem`).
 */
export type ValueBuilderInput = Omit<HookValueBuilders, "staticValues"> & {
    readonly type?: string;
    readonly staticValues?: Readonly<Record<string, unknown>>;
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
    valuesToUse: readonly ConfigKeyValuePath[],
    getCb: HookRead,
    models: HookModelRegistry | undefined,
): Promise<void> {
    const arrayValue = workingValues[arrayField];
    if (!Array.isArray(arrayValue) || arrayValue.length === 0) {
        return;
    }
    // Array items of an item field: sub-documents (read like the stored item).
    const arrayData: readonly DataRecord[] = arrayValue;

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
    const fetchedRecords = new Map<string, unknown>();

    for (const id of uniqueIds) {
        try {
            const result = await getCb({
                category: collectionName,
                data: { _id: id },
                models,
                skipNotFound: true,
            });
            if (result) {
                fetchedRecords.set(callToString(id), result);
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

        const record = fetchedRecords.get(callToString(itemId));
        if (!record) continue;

        // Apply each value mapping to the array item
        for (const valueMapping of valuesToUse) {
            const resolvedValue = getByPathStrict(record, valueMapping.value);
            if (resolvedValue !== undefined) {
                // Use setNestedValue to support dot notation in key
                setNestedValue(arrayItem, valueMapping.key, resolvedValue);
            }
        }
    }
}

/** Runs one `modifiedValues` rule (with its fallback source) against `workingValues`. */
function runModifiedValueRule(
    modified: ModifiedValueEntry,
    workingValues: Record<string, unknown>,
    user: HookUserContext | undefined,
): unknown {
    const run = ruleFunctions[modified.rule];
    if (!run) return undefined;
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
    return computed;
}

/**
 * Sets `path` (dot notation, e.g. `meta.trial.startDate`) on `output`,
 * shallow-copying every object on the way: they may be `staticValues`
 * literals shared with the config across requests.
 */
function setPathCopyingObjects(output: Record<string, unknown>, path: string, value: unknown): void {
    const keys = path.split(".");
    const lastKey = keys.pop() ?? path;
    let parent = output;
    for (const key of keys) {
        const existing = parent[key];
        const copy: Record<string, unknown> = isRecord(existing) ? { ...existing } : {};
        parent[key] = copy;
        parent = copy;
    }
    parent[lastKey] = value;
}

/** Single-record `fromDbValues` lookup: copies `valuesToUse` from the found document into `output`. */
async function applyFromDbLookup(
    item: FromDbEntry,
    output: Record<string, unknown>,
    workingValues: Record<string, unknown>,
    getCb: HookRead,
    models: HookModelRegistry | undefined,
): Promise<void> {
    // A new object: dynamicData must not mutate the shared config object across requests.
    const { filter: tempData, missing } = buildLookupFilter(
        item.data,
        item.dynamicData,
        (path) => output[path] ?? workingValues[path],
    );
    if (missing.length) {
        if (item.skipNotFound) return;
        throw new Error(
            `[runConfigActions] fromDbValues lookup on "${item.name}" needs ${missing.map((path) => `"${path}"`).join(", ")}, which is missing or empty`,
        );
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
            const resolvedValue = getByPathStrict(result, value?.value);
            if (resolvedValue !== undefined) {
                // Use setNestedValue to support dot notation in key
                setNestedValue(output, value?.key, resolvedValue);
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
    ruleConfig: ValueBuilderInput,
    workingValues: Record<string, unknown>,
    user?: HookUserContext,
    getCb?: HookRead,
    models?: HookModelRegistry,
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
                        : getByPathStrict(workingValues, mapping)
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
                    ? getByPathStrict(user, mapping)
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
            const entry: ModifiedValueEntry = modified;
            if (!ruleFunctions[entry.rule]) continue;
            const computed = runModifiedValueRule(entry, workingValues, user);
            if (computed !== undefined) {
                setPathCopyingObjects(output, entry.name, computed);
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

        for (const fromDbValue of ruleConfig.fromDbValues) {
            const item: FromDbEntry = fromDbValue;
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
                await applyFromDbLookup(item, output, workingValues, getCb, models);
            }
        }
    }

    return output;
}

/**
 * `disconnectRealtimeUser` hook: `by: "userId"` drops every socket of the user
 * (ban / deletion), `by: "userTenantId"` the sockets of one membership,
 * `by: "tenantId"` every socket of a (deleted) tenant. The id
 * is read from the committed item at `field` (default `_id`).
 */
async function runDisconnectRealtimeUserSideEffect(
    sideEffect: { by?: unknown; field: string },
    itemData: Record<string, unknown> | null | undefined,
): Promise<void> {
    const id: string = callOptionalToString(getByPathStrict(itemData ?? {}, sideEffect.field)) ?? "";
    const { disconnectRealtimeUser } = await import("@moix197/helpers");
    if (sideEffect.by === "userId") {
        await disconnectRealtimeUser({ userId: id });
    } else if (sideEffect.by === "userTenantId") {
        await disconnectRealtimeUser({ userTenantId: id });
    } else if (sideEffect.by === "tenantId") {
        await disconnectRealtimeUser({ tenantId: id });
    } else {
        console.warn("[executeSideEffects] 'disconnectRealtimeUser' skipped: unknown 'by'");
    }
}

interface SideEffectContext {
    itemData: Record<string, unknown>;
    changedFields?: string[];
    user?: HookUserContext;
    models: HookDbModels;
    broadcastCb?: HookBroadcast;
}

/** The membership's tenant id (populated tenant `_id`, else the raw value). */
function membershipTenantIdString(user: HookUserContext | undefined): string | undefined {
    return (
        callToStringIfPresent(readProperty(user?.userTenant?.tenantId, "_id")) ||
        user?.userTenant?.tenantId?.toString()
    );
}

async function runSendEmailSideEffect(
    sideEffect: SendEmailSideEffect,
    { itemData, changedFields, user, models }: SideEffectContext,
): Promise<void> {
    // Import and execute email hook
    const { handleEmailHook } =
        await import("@moix197/mailer/server");

    // Resolve subject/body from {en,es} objects or pass through
    // plain strings unchanged (backward-compatible).
    // resolveTenantLocaleById never throws — "en" fallback is
    // guaranteed internally on not-found or DB error.
    const tenantId =
        callOptionalToString(itemData.tenantId) ||
        membershipTenantIdString(user) ||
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

    const linkValues = await readEmailLinkValues(tenantId, { getDataFromDb, models });

    await handleEmailHook({
        recipients: sideEffect.recipients,
        email: localizedEmail,
        sendingStrategy: sideEffect.sendingStrategy,
        condition: sideEffect.condition,
        triggerFields: sideEffect.triggerFields,
        // Last: the item's own values never decide where a link leads
        itemData: { ...itemData, ...linkValues },
        changedFields,
        user,
        models,
    });

    console.log(`[executeSideEffects] Email sent successfully`);
}

async function runBroadcastRefetchSideEffect(
    sideEffect: BroadcastRefetchSideEffect,
    { itemData, user }: SideEffectContext,
): Promise<void> {
    // Import and execute broadcast
    const { broadcastRealtimeEvent } =
        await import("@moix197/helpers");

    // Membership items (scope + userTenantId): refetch only for
    // that member's sockets (room `user:<userTenantId>`).
    const scope = getByPathStrict(itemData, "scope");
    const userTenantId = callOptionalToString(getByPathStrict(itemData, "userTenantId"));

    // Determine tenant ID (ids are sent as strings: the broadcast is JSON)
    const tenantId =
        callOptionalToString(itemData.tenantId) ||
        callOptionalToString(readProperty(user?.userTenant?.tenantId, "_id")) ||
        callOptionalToString(user?.userTenant?.tenantId) ||
        "";

    if (typeof scope === "string" && scope && isObjectIdString(userTenantId)) {
        // Member-specific broadcast (membership created / deleted)
        await broadcastRealtimeEvent({
            event: "scope:refetch",
            category: scope,
            tenantId,
            targetUserTenantId: userTenantId,
        });

        console.log(
            `[executeSideEffects] Broadcast refetch for scope: ${scope} to member: ${userTenantId}`,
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
            "[executeSideEffects] 'broadcastRefetch' skipped: neither (scope + userTenantId) nor category found",
        );
    }
}

async function runBroadcastUpdateSideEffect(
    sideEffect: BroadcastUpdateSideEffect,
    { itemData, user, models, broadcastCb }: SideEffectContext,
): Promise<void> {
    // Deferred broadcast for hook-updated items (fires after transaction commits)
    if (!broadcastCb) return;
    // The hook filter may hold an id from item values: pin the re-read to the
    // server tenant so another tenant's document is neither read nor broadcast.
    const pinTenantId = membershipTenantIdString(user) || idToString(itemData.tenantId);
    if (!isObjectIdString(pinTenantId)) {
        console.warn("[executeSideEffects] 'broadcastUpdate' skipped: no tenant to pin the read to");
        return;
    }
    // Fetch the updated document to broadcast current state
    const { checkIfItemExistsOnDb } =
        await import("@moix197/db/server");
    const read = buildTenantPinnedRead(checkIfItemExistsOnDb, pinTenantId);
    const updatedDoc = await read({
        category: sideEffect.category,
        data: sideEffect.filter,
        models,
        modelKey: sideEffect.modelKey,
        skipNotFound: true,
    });

    if (updatedDoc) {
        const tenantId =
            callOptionalToString(readProperty(updatedDoc, "tenantId")) ||
            callOptionalToString(itemData.tenantId) ||
            "";

        await broadcastCb({
            category: sideEffect.category,
            itemId: callToStringIfPresent(readProperty(updatedDoc, "_id")) || "",
            item: updatedDoc,
            tenantId,
        });
    }
}

async function runScheduleJobSideEffect(sideEffect: ScheduleJobSideEffect): Promise<void> {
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
}

async function runSendNotificationSideEffect(
    sideEffect: SendNotificationSideEffect,
    { itemData, user, models }: SideEffectContext,
): Promise<void> {
    // Queue notification job for async processing (data is committed by now)
    const { QueueManager, toSerializedJobData } = await import("@moix197/queue/server");

    const jobPayload = {
        itemData: { ...itemData },
        hookConfig: {
            recipients: sideEffect.recipients,
            notification: sideEffect.notification,
            fromDbValues: sideEffect.fromDbValues,
        },
        userContext: {
            senderId: callToStringIfPresent(user?.userTenant?._id),
            senderDisplay: user?.userTenant?.display
                ? {
                      name: user.userTenant.display.name,
                      email: user.userTenant.display.email,
                  }
                : null,
            tenantId: callToStringIfPresent(
                readProperty(user?.userTenant?.tenantId, "_id") ??
                user?.userTenant?.tenantId,
            ),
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

        // Same JSON round-trip a queued job gets, so the processor
        // sees identical data (ObjectIds/Dates as strings) either way. The cast
        // holds: only `unknown` item values change type in the round-trip.
        await processNotificationJob(toSerializedJobData(jobPayload) as typeof jobPayload, {
            models,
            addItemToDb,
            checkIfItemExistsOnDb,
        });
    }
}

async function runSideEffect(sideEffect: HookSideEffect, context: SideEffectContext): Promise<void> {
    const { itemData, broadcastCb } = context;
    if (sideEffect.type === "sendEmail") {
        await runSendEmailSideEffect(sideEffect, context);
    } else if (sideEffect.type === "broadcastRefetch") {
        await runBroadcastRefetchSideEffect(sideEffect, context);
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
        await runBroadcastUpdateSideEffect(sideEffect, context);
    } else if (sideEffect.type === "disconnectRealtimeUser") {
        await runDisconnectRealtimeUserSideEffect(sideEffect, itemData);
    } else if (sideEffect.type === "scheduleJob") {
        await runScheduleJobSideEffect(sideEffect);
    } else if (sideEffect.type === "sendNotification") {
        await runSendNotificationSideEffect(sideEffect, context);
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
    sideEffects: readonly HookSideEffect[],
    context: SideEffectContext,
): Promise<void> {
    for (const sideEffect of sideEffects) {
        try {
            await runSideEffect(sideEffect, context);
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

// ---------- runConfigActions ----------

/** The route's own insert (`afterNew`): runs first, in the hook transaction. */
interface MainOperation {
    type: "insert";
    category: string;
    data: DataRecord;
    modelKey?: string;
}

interface InsertOperation {
    type: "insert";
    category: string;
    data: DataRecord;
    modelKey?: string;
    isMainOperation?: boolean;
    originalConfig?: HookActionOfType<"newItem" | "newItemsFromArray">;
}

interface UpdateOperation {
    type: "update";
    category: string;
    filter: Filter;
    update: DataRecord;
    modelKey?: string;
    isMainOperation?: boolean;
    originalConfig: HookActionOfType<"updateItem">;
}

type DbOperation = InsertOperation | UpdateOperation;

export interface RunConfigActionsOptions<TModels extends HookDbModels = HookDbModels> {
    config: readonly HookAction[] | undefined;
    values: DataRecord;
    changedFields?: string[];
    user?: HookUserContext;
    cb?: HookWrite<TModels>;
    transactionCb?: HookTransactionWrite;
    getCb: HookReadInput;
    models: TModels;
    mainOperation?: MainOperation;
    broadcastCb?: HookBroadcast;
    executionDepth?: number; // Track recursion depth for nested hooks
    getConfigByCategoryCb?: HookConfigLookup; // Get config for recursive hooks
    session?: ClientSession; // External MongoDB session for atomic transactions
}

/**
 * What the implementation accepts: entries are narrowed by
 * `isHookActionEntry`; `getCb` is checked bivariantly (`HookReadInput`).
 */
interface EngineOptions<TModels extends HookDbModels>
    extends Omit<RunConfigActionsOptions<TModels>, "config" | "getCb"> {
    config: readonly unknown[] | undefined;
    getCb: HookReadInput;
}

export interface RunConfigActionsResult {
    resultValues: DataRecord;
    sideEffects: HookSideEffect[];
}

/** State shared by the per-action handlers of one `runConfigActions` call. */
interface ActionRun<TModels extends HookDbModels> {
    values: DataRecord;
    resultValues: DataRecord;
    user: HookUserContext | undefined;
    cb: HookWrite<TModels> | undefined;
    getCb: HookRead;
    committedReadCb: HookRead;
    constraintReadCb: HookRead;
    models: TModels;
    mainOperation: MainOperation | undefined;
    broadcastCb: HookBroadcast | undefined;
    session: ClientSession | undefined;
    dbOperations: DbOperation[];
    sideEffects: HookSideEffect[];
}

/** The gates every action may carry (`deleteItem` carries none). */
type HookActionGates = {
    readonly type: string;
    readonly condition?: HookCondition;
    readonly triggerFields?: readonly string[];
};

/** Applies the `condition` and `triggerFields` gates, in that order. */
function passesActionGates(
    action: HookActionGates,
    resultValues: DataRecord,
    user: HookUserContext | undefined,
    changedFields: string[] | undefined,
): boolean {
    // Check condition if present (universal conditional logic)
    if (action.condition) {
        if (!isHookConditionMet(action.condition, resultValues, user)) return false; // Skip this entire config block
    }

    // Check if this hook should run based on changed fields
    if (action.triggerFields && changedFields) {
        const shouldRun = action.triggerFields.some((field: string) =>
            changedFields.includes(field),
        );

        if (!shouldRun) return false; // Skip this hook
    }
    return true;
}

/**
 * Compile-time exhaustiveness check for the action switch. Unlike
 * `assertNeverHookAction` it does not throw: an entry with an unknown `type`
 * (only its value builders run) is skipped at runtime, as before.
 */
function skipUnknownHookAction(action: never): void {
    void action;
}

function handleNewItem<TModels extends HookDbModels>(
    action: HookActionOfType<"newItem">,
    computed: Record<string, unknown>,
    run: ActionRun<TModels>,
): void {
    const { cb, models, mainOperation, resultValues } = run;
    if (!cb || !models) {
        console.warn(
            "[runConfigActions] 'newItem' skipped: cb/models not provided.",
        );
        return;
    }
    if (typeof computed === "object" && !Array.isArray(computed)) {
        // Pre-resolve insertedItemValues that reference the main operation
        const finalData = { ...computed };

        if (action.insertedItemValues) {
            Object.entries(action.insertedItemValues).forEach(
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
                        const resolved = getByPathStrict(resultValues, value);
                        if (resolved !== undefined) {
                            finalData[key] = resolved;
                        }
                    }
                },
            );
        }

        run.dbOperations.push({
            type: "insert",
            category: action.category,
            data: finalData,
            modelKey: action.modelKey,
            originalConfig: action,
        });
    }
}

/** One item built by `newItemsFromArray` from a source array entry. */
function buildItemFromArrayEntry(
    action: HookActionOfType<"newItemsFromArray">,
    entry: DataRecord,
    resultValues: DataRecord,
    user: HookUserContext | undefined,
): DataRecord {
    // 3. Build values: staticValues + insertedItemValues + arrayEntryValues + modifiedValues
    const itemData: Record<string, unknown> = {};

    // staticValues — literal values
    if (action.staticValues) {
        Object.assign(itemData, action.staticValues);
    }

    // insertedItemValues — resolved from parent resultValues
    if (action.insertedItemValues) {
        for (const [fieldName, mapping] of Object.entries(
            action.insertedItemValues,
        )) {
            if (typeof mapping === "string") {
                const resolved = getByPathStrict(resultValues, mapping);
                if (resolved !== undefined) {
                    setNestedValue(itemData, fieldName, resolved);
                }
            }
        }
    }

    // arrayEntryValues — resolved from the current array entry
    if (action.arrayEntryValues) {
        for (const [fieldName, mapping] of Object.entries(
            action.arrayEntryValues,
        )) {
            if (typeof mapping === "string") {
                const resolved = getByPathStrict(entry, mapping);
                if (resolved !== undefined) {
                    setNestedValue(itemData, fieldName, resolved);
                }
            }
        }
    }

    // modifiedValues — computed via ruleFunctions (e.g., "now")
    if (action.modifiedValues?.length) {
        for (const modifiedValue of action.modifiedValues) {
            const modified: ModifiedValueEntry = modifiedValue;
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
    return itemData;
}

async function handleNewItemsFromArray<TModels extends HookDbModels>(
    action: HookActionOfType<"newItemsFromArray">,
    run: ActionRun<TModels>,
): Promise<void> {
    const { getCb, cb, models, values, resultValues, user, committedReadCb } = run;
    if (!getCb || !cb || !models) {
        console.warn(
            "[runConfigActions] 'newItemsFromArray' skipped: getCb/cb/models not provided.",
        );
        return;
    }

    // 1. Resolve sourceFromDb — fetch the source document and extract the array
    const src = action.sourceFromDb;
    if (!src?.name || !src?.arrayField) {
        console.warn(
            "[runConfigActions] 'newItemsFromArray' skipped: sourceFromDb.name or arrayField missing.",
        );
        return;
    }

    const { filter: fetchFilter, missing } = buildLookupFilter(
        undefined,
        src.dynamicData,
        (path) => resultValues[path] ?? values[path],
    );
    if (missing.length) {
        console.warn(
            `[runConfigActions] 'newItemsFromArray' skipped: sourceFromDb '${src.name}' needs ${missing.join(", ")}, which is missing or empty.`,
        );
        return;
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
        return;
    }

    const sourceArray = readProperty(sourceDoc, src.arrayField);
    if (!Array.isArray(sourceArray) || sourceArray.length === 0) {
        // Empty array — nothing to create, not an error
        return;
    }
    // Entries of a stored array field: sub-documents.
    const entries: readonly DataRecord[] = sourceArray;

    // 2. Iterate array entries, respecting repeatByField
    for (const entry of entries) {
        const repeatValue = action.repeatByField ? entry[action.repeatByField] : undefined;
        const repeatCount =
            action.repeatByField && typeof repeatValue === "number"
                ? repeatValue
                : 1;

        for (let i = 0; i < repeatCount; i++) {
            run.dbOperations.push({
                type: "insert",
                category: action.category,
                data: buildItemFromArrayEntry(action, entry, resultValues, user),
                modelKey: action.modelKey,
                originalConfig: action,
            });
        }
    }
}

function handleUpdateItem<TModels extends HookDbModels>(
    action: HookActionOfType<"updateItem">,
    computed: Record<string, unknown>,
    run: ActionRun<TModels>,
): void {
    const { cb, models, mainOperation, resultValues } = run;
    if (!cb || !models) {
        console.warn(
            "[runConfigActions] 'updateItem' skipped: cb/models not provided.",
        );
        return;
    }

    // Pre-resolve update data and insertedItemValues
    const updateData: Record<string, unknown> = { ...computed };

    // Add static values
    if (action.staticValues) {
        Object.assign(updateData, action.staticValues);
    }

    // Resolve insertedItemValues references
    if (action.insertedItemValues) {
        Object.entries(action.insertedItemValues).forEach(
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
                    const resolved = getByPathStrict(resultValues, value);
                    if (resolved !== undefined) {
                        updateData[key] = resolved;
                    }
                }
            },
        );
    }

    // Fail closed: an unresolvable filter must never become a broad write.
    const updateFilter = resolveHookFilter(
        action.filter ?? { _id: action.itemId },
        resultValues,
    );
    if (!updateFilter) {
        throw new Error(
            `[runConfigActions] 'updateItem' on "${action.category}" has an unresolved filter`,
        );
    }

    run.dbOperations.push({
        type: "update",
        category: action.category,
        filter: updateFilter,
        update: updateData,
        modelKey: action.modelKey,
        originalConfig: action,
    });
}

async function handleCustomActionNewItem<TModels extends HookDbModels>(
    action: HookActionOfType<"customActionNewItem">,
    run: ActionRun<TModels>,
): Promise<void> {
    const { cb, models, resultValues, user, committedReadCb } = run;
    if (!cb || !models) {
        console.warn(
            "[runConfigActions] 'customActionNewItem' skipped: cb/models not provided.",
        );
        return;
    }

    // Get hook configuration from customActionHooks
    const hookConfig = action.hookConfig;

    if (!hookConfig || !hookConfig.valuesToUseForNewItem) {
        console.warn(
            "[runConfigActions] 'customActionNewItem' skipped: hookConfig or valuesToUseForNewItem not provided.",
        );
        return;
    }

    // Convert config format to buildValuesFromConfig format (stays DRY!)
    const { convertCustomActionConfig } =
        await import("@moix197/helpers");
    const { insertedItemValues, staticValues } =
        convertCustomActionConfig(
            hookConfig.valuesToUseForNewItem,
            resultValues, // parent data (e.g., a repair)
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
    run.dbOperations.push({
        type: "insert",
        category: hookConfig.targetCategory,
        data: newItemData,
        modelKey: hookConfig.targetCategory,
    });
}

/** `countDocuments` slice of a model (validateItemsLimit). */
interface CountQuery extends PromiseLike<number> {
    session(session: ClientSession): CountQuery;
}
interface CountableModel {
    countDocuments(filter: Filter): CountQuery;
}

/**
 * Count filter of `validateItemsLimit`: each scope field from the values (else
 * the user context), pinned to the caller's server tenant. Fails closed: a
 * missing scope value or tenant throws instead of widening the count.
 */
function buildItemsLimitFilter(
    action: HookActionOfType<"validateItemsLimit">,
    resultValues: DataRecord,
    user: HookUserContext | undefined,
): Filter {
    const filter: Filter = {};
    for (const field of action.scopeFields ?? []) {
        if (field === "tenantId") continue; // always the server tenant, below
        const value = isHookValueEmpty(resultValues[field]) ? getByPathStrict(user, field) : resultValues[field];
        if (isHookValueEmpty(value)) {
            throw new Error(`[runConfigActions] 'validateItemsLimit': scope field "${field}" is missing`);
        }
        filter[field] = value;
    }
    return scopeFilterToTenant(filter, idToString(user?.userTenant?.tenantId));
}

async function handleValidateItemsLimit<TModels extends HookDbModels>(
    action: HookActionOfType<"validateItemsLimit">,
    run: ActionRun<TModels>,
): Promise<void> {
    const { models, resultValues, user, session } = run;
    if (!models) {
        console.warn(
            "[runConfigActions] 'validateItemsLimit' skipped: models not provided.",
        );
        return;
    }

    const maxItems = action.maxItems || 5;
    const countFilter = buildItemsLimitFilter(action, resultValues, user);

    try {
        // The counted model is the action's own: never an item value (`category`
        // may be a client field, e.g. a filter preset's target category).
        const model = models[action.category];
        if (!model) {
            throw new Error(`[runConfigActions] 'validateItemsLimit': no model for "${action.category}"`);
        }

        assertModelMethod<CountableModel>(model, "countDocuments", "model");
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
}

/**
 * Filter of `preventDuplicateCreate`. String values are paths: `user.` /
 * `userTenant.` on the user context, others on the working values; other
 * values are literals. Every match field is required: an absent (or empty)
 * value throws, because dropping it or matching its path string would let a
 * duplicate through (interests / aiContexts need scope + scopeId).
 */
function buildDuplicateCheckFilter(
    category: string,
    matchFields: Readonly<Record<string, unknown>>,
    resultValues: DataRecord,
    user: HookUserContext | undefined,
): Filter {
    const checkFilter: Filter = {};
    for (const [dbField, valuePath] of Object.entries(matchFields)) {
        if (typeof valuePath !== "string") {
            checkFilter[dbField] = valuePath;
            continue;
        }
        const fromUser = valuePath.startsWith("userTenant.") || valuePath.startsWith("user.");
        const value = getByPathStrict(fromUser ? user : resultValues, valuePath);
        if (isHookValueEmpty(value)) {
            throw new Error(
                `[runConfigActions] 'preventDuplicateCreate' on "${category}": match field "${dbField}" (${valuePath}) is missing`,
            );
        }
        checkFilter[dbField] = value;
    }
    return checkFilter;
}

async function handlePreventDuplicateCreate<TModels extends HookDbModels>(
    action: HookActionOfType<"preventDuplicateCreate">,
    run: ActionRun<TModels>,
): Promise<void> {
    const { getCb, models, resultValues, user, constraintReadCb } = run;
    if (!getCb || !models) {
        console.warn(
            "[runConfigActions] 'preventDuplicateCreate' skipped: getCb/models not provided.",
        );
        return;
    }

    const category = action.category;
    const matchFields = action.matchFields || {};
    const errorMessage =
        action.errorMessage || `A duplicate record already exists`;

    const checkFilter = buildDuplicateCheckFilter(category, matchFields, resultValues, user);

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
}

/**
 * Lookup filter of `validateStatusTransition` (default `{ _id }`). String
 * values are working-values paths, else literals (invoices: `kind:
 * "one_time"`); `literalStrings` lists the keys that fell back to a literal.
 */
function buildStatusLookupFilter(
    action: HookActionOfType<"validateStatusTransition">,
    resultValues: DataRecord,
): { lookupFilter: Filter; literalStrings: string[] } {
    if (!action.lookupFilter) {
        if (isHookValueEmpty(resultValues._id)) {
            throw new Error(`Status transition validation on "${action.category}" needs the item _id.`);
        }
        return { lookupFilter: { _id: resultValues._id }, literalStrings: [] };
    }
    const lookupFilter: Filter = {};
    const literalStrings: string[] = [];
    for (const [key, valuePath] of Object.entries(action.lookupFilter)) {
        if (typeof valuePath !== "string") {
            lookupFilter[key] = valuePath;
            continue;
        }
        const resolved = getByPathStrict(resultValues, valuePath);
        if (resolved === undefined || resolved === null) literalStrings.push(key);
        lookupFilter[key] = resolved ?? valuePath;
    }
    return { lookupFilter, literalStrings };
}

async function handleValidateStatusTransition<TModels extends HookDbModels>(
    action: HookActionOfType<"validateStatusTransition">,
    run: ActionRun<TModels>,
): Promise<void> {
    const { getCb, models, resultValues, constraintReadCb } = run;
    if (!getCb || !models) {
        console.warn(
            "[runConfigActions] 'validateStatusTransition' skipped: getCb/models not provided.",
        );
        return;
    }

    const newStatus = resultValues[action.field || "status"];
    if (!newStatus) return;

    const { lookupFilter, literalStrings } = buildStatusLookupFilter(action, resultValues);

    const currentDoc = await constraintReadCb({
        category: action.category,
        data: lookupFilter,
        models,
        skipNotFound: true,
    });

    // Fail closed. Name the string values that were not paths in the values:
    // a missing field (e.g. no _id) is the usual cause, not a real literal.
    if (!currentDoc) {
        const hint = literalStrings.length
            ? ` (lookupFilter values not found in the item, used as literals: ${literalStrings.join(", ")})`
            : "";
        throw new Error(`Document not found for status transition validation on "${action.category}"${hint}.`);
    }

    const currentStatus = readProperty(currentDoc, action.field || "status");

    // Unchecked statuses: only compared with the config's lists, so anything unexpected is not allowed.
    if (!isTransitionAllowed(action.allowedTransitions || {}, currentStatus as string, newStatus as string)) {
        const errorMessage =
            action.errorMessage ||
            `Status transition from "${currentStatus}" to "${newStatus}" is not allowed.`;
        throw new Error(errorMessage);
    }
}

function handleValidateProviderCurrencyConstraint(resultValues: DataRecord): void {
    // Unchecked item values: only `supportedCurrencies` being an array is verified below.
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
}

/** `findOneAndUpdate` with an aggregation-pipeline update (atomicVersionCreate). */
interface PipelineUpdateModel {
    findOneAndUpdate(
        filter: Filter,
        pipeline: readonly Record<string, unknown>[],
        options: { updatePipeline: true; session?: ClientSession },
    ): PromiseLike<unknown>;
}

async function handleAtomicVersionCreate<TModels extends HookDbModels>(
    action: HookActionOfType<"atomicVersionCreate">,
    run: ActionRun<TModels>,
): Promise<void> {
    const { models, resultValues, user, session } = run;
    if (!models) {
        console.warn(
            "[runConfigActions] 'atomicVersionCreate' skipped: models not provided.",
        );
        return;
    }

    const maxVersions = action.maxVersions || 20;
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
    const modelKey = action.modelKey || action.category;
    const model = models[String(modelKey)];

    if (!model) {
        console.warn(
            `[runConfigActions] 'atomicVersionCreate' skipped: model not found for ${modelKey}`,
        );
        return;
    }

    const docId = resultValues._id;

    // Pinned to the caller's server tenant (raw model call: no db-layer guard).
    const tenantFilter = scopeFilterToTenant({ _id: docId }, idToString(user?.userTenant?.tenantId));
    assertModelMethod<PipelineUpdateModel>(model, "findOneAndUpdate", "model");
    await model.findOneAndUpdate(
        tenantFilter,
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
                            { $ifNull: ["$versions", []] },
                            [
                                {
                                    // Already the new number: the stage above raised it
                                    version: "$currentVersion",
                                    status: "draft",
                                    createdAt: "$$NOW",
                                },
                            ],
                        ],
                    },
                },
            },
        ],
        // Mongoose refuses a pipeline without this option
        { updatePipeline: true, ...(session && { session }) },
    );

    // Update resultValues to reflect the new version
    const newVersion =
        typeof currentVersion === "number" ? currentVersion + 1 : 2;
    resultValues.currentVersion = newVersion;
}

async function handleScheduleJob<TModels extends HookDbModels>(
    action: HookActionOfType<"scheduleJob">,
    run: ActionRun<TModels>,
): Promise<void> {
    const { resultValues, user, committedReadCb, models } = run;
    const resolvedJobData = await buildValuesFromConfig(
        action.data || {},
        resultValues,
        user,
        committedReadCb,
        models,
    );

    const resolvedJobId = action.jobId
        ? interpolateString(action.jobId, resultValues)
        : undefined;

    run.sideEffects.push({
        type: "scheduleJob",
        queueName: action.queueName,
        jobName: action.jobName,
        jobId: resolvedJobId,
        delay: action.delay,
        priority: action.priority,
        resolvedData: resolvedJobData,
    });
}

/**
 * Runs one action after its value builders were merged into resultValues.
 * Same `type` -> handler mapping (and the same no-op types) as the engine's
 * former if-chain.
 */
async function dispatchHookAction<TModels extends HookDbModels>(
    action: HookAction,
    computed: Record<string, unknown>,
    run: ActionRun<TModels>,
): Promise<void> {
    switch (action.type) {
        case "addValue":
            // Already merged above
            return;
        case "newItem":
            return handleNewItem(action, computed, run);
        case "newItemsFromArray":
            return handleNewItemsFromArray(action, run);
        case "updateItem":
            return handleUpdateItem(action, computed, run);
        case "customActionNewItem":
            return handleCustomActionNewItem(action, run);
        case "sendEmail":
            if (!run.models) {
                console.warn(
                    "[runConfigActions] 'sendEmail' skipped: models not provided.",
                );
                return;
            }
            // COLLECT email side effect instead of executing immediately
            run.sideEffects.push({
                type: "sendEmail",
                recipients: action.recipients,
                email: action.email,
                sendingStrategy: action.sendingStrategy,
                condition: action.condition,
                triggerFields: action.triggerFields,
            });
            return;
        case "validateItemsLimit":
            return handleValidateItemsLimit(action, run);
        case "preventDuplicateCreate":
            return handlePreventDuplicateCreate(action, run);
        case "rateLimit":
            return runRateLimitHook(action, run.user);
        case "validateStatusTransition":
            return handleValidateStatusTransition(action, run);
        case "validateMembershipChange":
            return runMembershipChangeGuard({
                operation: action.operation === "delete" ? "delete" : "update",
                values: run.resultValues,
                user: run.user,
                getCb: run.constraintReadCb,
                models: run.models,
                session: run.session,
            });
        case "validateProviderCurrencyConstraint":
            return handleValidateProviderCurrencyConstraint(run.resultValues);
        case "atomicVersionCreate":
            return handleAtomicVersionCreate(action, run);
        case "ensureSingleDefault":
            return runEnsureSingleDefault({
                hook: action,
                values: run.resultValues,
                user: run.user,
                models: run.models,
                session: run.session,
            });
        case "broadcastRefetch":
            if (!run.broadcastCb) {
                console.warn(
                    "[runConfigActions] 'broadcastRefetch' skipped: broadcastCb not provided.",
                );
                return;
            }
            // COLLECT broadcast side effect instead of executing immediately
            run.sideEffects.push({
                type: "broadcastRefetch",
                category: action.category,
            });
            return;
        case "scheduleJob":
            return handleScheduleJob(action, run);
        case "sendNotification":
        case "disconnectRealtimeUser":
            // Collected before the value builders run (runConfigActions)
            return;
        case "deleteItem":
            // afterDelete cascade: run by the delete route, never here
            return;
        default:
            return skipUnknownHookAction(action);
    }
}

/** Post-commit-only actions, collected without running the value builders. */
function collectPostCommitOnlyAction(action: HookAction, sideEffects: HookSideEffect[]): boolean {
    // sendNotification is deferred to post-commit side-effects.
    // Skip buildValuesFromConfig entirely — fromDbValues lookups
    // can't see uncommitted data inside a transaction.
    if (action.type === "sendNotification") {
        sideEffects.push({
            type: "sendNotification",
            recipients: action.recipients,
            notification: action.notification,
            fromDbValues: action.fromDbValues,
        });
        return true;
    }

    // Post-commit only: sockets must not drop for a write that rolls back.
    if (action.type === "disconnectRealtimeUser") {
        const sideEffect: DisconnectRealtimeUserSideEffect = {
            type: "disconnectRealtimeUser",
            by: action.by,
            field: action.field ?? "_id",
        };
        sideEffects.push(sideEffect);
        return true;
    }
    return false;
}

/** Tenant id sent with a hook-created item's broadcast. */
function insertedItemTenantId(insertedItem: unknown, values: DataRecord): string {
    // Ids are stringified: the broadcast payload is JSON.
    return (
        callOptionalToString(readProperty(insertedItem, "tenantId")) ||
        callOptionalToString(values.tenantId) ||
        ""
    );
}

/** The insert operation behind the transaction result at `index` (results keep the operations' order). */
function insertOpAt(insertOps: InsertOperation[], index: number): InsertOperation {
    const operation = insertOps[index];
    if (!operation) throw new Error(`[runConfigActions] transaction result ${index} has no insert operation`);
    return operation;
}

/** Inserts the collected operations in one transaction; maps `<category>Id` -> inserted id. */
async function runInsertTransaction<TModels extends HookDbModels>(
    insertOps: InsertOperation[],
    transactionCb: HookTransactionWrite,
    run: ActionRun<TModels>,
) {
    // Execute insert operations first to get IDs (touch-point 1: pass session)
    let insertResults: readonly TransactionStepResult[] = [];
    if (insertOps.length > 0) {
        insertResults = await transactionCb(insertOps, run.session);
    }

    // Create a map of results for reference resolution
    const resultMap = new Map<string, unknown>();
    let mainOperationResult: unknown = null;

    insertResults.forEach((result, index: number) => {
        const operation = insertOpAt(insertOps, index);
        resultMap.set(`${operation.category}Id`, readProperty(result, "id"));

        // Store main operation result for return value
        if (operation.isMainOperation) {
            mainOperationResult = readProperty(result, "data");
            // Also map the main operation ID for cross-references
            resultMap.set("_id", readProperty(result, "id"));
        }
    });

    // Defer broadcast side-effects for inserted items (fires after transaction commits)
    for (const [index, result] of insertResults.entries()) {
        const operation = insertOpAt(insertOps, index);

        // Skip main operation - it's broadcast separately in the route
        if (operation.isMainOperation) continue;

        const data = readProperty(result, "data");
        const sideEffect: BroadcastSideEffect = {
            type: "broadcast",
            category: operation.category,
            itemId:
                callToStringIfPresent(readProperty(result, "id")) ||
                callToStringIfPresent(readProperty(data, "_id")) ||
                "",
            item: data,
            tenantId: insertedItemTenantId(data, run.values),
        };
        run.sideEffects.push(sideEffect);
    }
    return { insertResults, resultMap, mainOperationResult };
}

/** Runs the target category's `afterNew` hooks for inserts flagged `triggerAfterHooks`. */
async function runTriggeredAfterNewHooks<TModels extends HookDbModels>(
    insertOps: InsertOperation[],
    insertResults: readonly TransactionStepResult[],
    options: EngineOptions<TModels>,
    depth: number,
    run: ActionRun<TModels>,
): Promise<void> {
    const { getConfigByCategoryCb } = options;
    if (!getConfigByCategoryCb) return;
    for (const [index, result] of insertResults.entries()) {
        const operation = insertOpAt(insertOps, index);

        // Check if this operation should trigger afterNew hooks
        if (operation.originalConfig?.triggerAfterHooks) {
            try {
                // Get user's industry for config lookup
                const userIndustry = readMembershipIndustry(options.user?.userTenant);
                const targetConfig = getConfigByCategoryCb(
                    operation.category,
                    userIndustry,
                );

                if (targetConfig?.afterNew) {
                    // Recursively execute the target item's afterNew hooks
                    // Thread session + capture return to bubble side-effects
                    const recursiveResult = await runConfigActions({
                        config: targetConfig.afterNew,
                        values: readInsertedData(result),
                        user: options.user,
                        cb: options.cb,
                        getCb: options.getCb,
                        transactionCb: options.transactionCb,
                        broadcastCb: options.broadcastCb,
                        models: options.models,
                        executionDepth: depth + 1,
                        getConfigByCategoryCb,
                        session: options.session,
                    });
                    run.sideEffects.push(...(recursiveResult.sideEffects || []));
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

/** The created document of an insert step (`data`), as hook values. */
function readInsertedData(result: TransactionStepResult): DataRecord {
    // Insert steps always carry `data` (the created document as a plain object).
    return "data" in result ? asIndexable(result.data) : {};
}

/**
 * Replaces `{ _placeholder: "<category>Id" }` values with ids inserted earlier
 * in this run. Throws when one cannot be resolved: a placeholder object must
 * never be written to the database.
 */
function resolveUpdatePlaceholders(operation: UpdateOperation, resultMap: Map<string, unknown>): DataRecord {
    const updateData = { ...operation.update };

    Object.keys(updateData).forEach((key) => {
        const value = updateData[key];
        if (!isRecord(value) || !("_placeholder" in value)) return;
        const placeholderValue = value._placeholder;
        const resolved = typeof placeholderValue === "string" ? resultMap.get(placeholderValue) : undefined;
        if (resolved === undefined || resolved === null) {
            throw new Error(
                `[runConfigActions] 'updateItem' on "${operation.category}": "${key}" references "${String(placeholderValue)}", which no earlier insert of this hook run produced`,
            );
        }
        updateData[key] = resolved;
    });
    return updateData;
}

/** Multi-operation path: inserts in a transaction, recursive afterNew, then updates. */
async function runTransactionalOperations<TModels extends HookDbModels>(
    dbOperations: DbOperation[],
    transactionCb: HookTransactionWrite,
    options: EngineOptions<TModels>,
    depth: number,
    run: ActionRun<TModels>,
): Promise<void> {
    const { cb, models, session } = options;
    // Separate insert and update operations
    const insertOps = dbOperations.filter((op): op is InsertOperation => op.type === "insert");
    const updateOps = dbOperations.filter((op): op is UpdateOperation => op.type === "update");

    const { insertResults, resultMap, mainOperationResult } = await runInsertTransaction(
        insertOps,
        transactionCb,
        run,
    );

    // Trigger afterNew hooks recursively for items with triggerAfterHooks flag
    await runTriggeredAfterNewHooks(insertOps, insertResults, options, depth, run);

    // If we have a main operation, update resultValues with its result
    if (mainOperationResult) {
        Object.assign(run.resultValues, mainOperationResult);
    }

    // Execute update operations with resolved references
    for (const operation of updateOps) {
        const updateData = resolveUpdatePlaceholders(operation, resultMap);

        // Execute the update (touch-point 2: pass session)
        await callHookWrite(cb, {
            category: operation.category,
            data: updateData,
            models,
            isUpdate: true,
            filter: operation.filter,
            modelKey: operation.modelKey,
            session,
        });
    }

    // Defer broadcast side-effects for updated items (fires after transaction commits)
    for (const operation of updateOps) {
        // Skip main operation - it's broadcast separately in the route
        if (operation.isMainOperation) continue;

        run.sideEffects.push({
            type: "broadcastUpdate",
            category: operation.category,
            filter: operation.filter,
            modelKey: operation.modelKey || operation.category,
        });
    }
}

/** `cb(args)` where the engine calls it unguarded: a missing cb fails as the direct call does. */
function callHookWrite<TModels extends HookDbModels>(
    cb: HookWrite<TModels> | undefined,
    args: Parameters<HookWrite<TModels>>[0],
): Promise<unknown> {
    if (!cb) throw new TypeError("cb is not a function");
    return cb(args);
}

/** Single operation or no transaction support: one cb call per operation. */
async function runSequentialOperations<TModels extends HookDbModels>(
    dbOperations: DbOperation[],
    options: EngineOptions<TModels>,
    run: ActionRun<TModels>,
): Promise<void> {
    const { cb, models, session, values } = options;
    // `<category>Id` -> id of the item inserted earlier in this loop (updateItem placeholders).
    const resultMap = new Map<string, unknown>();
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
                modelKey: operation.modelKey,
                session,
            });
            const insertedId = readProperty(result, "_id");
            resultMap.set(operation.isMainOperation ? "_id" : `${operation.category}Id`, insertedId);

            // Defer broadcast side-effect for insert
            if (!operation.isMainOperation) {
                run.sideEffects.push({
                    type: "broadcast",
                    category: operation.category,
                    itemId: callToStringIfPresent(readProperty(result, "_id")) || "",
                    item: result,
                    tenantId: insertedItemTenantId(result, values),
                });
            }
        } else if (operation.type === "update") {
            const updateData = resolveUpdatePlaceholders(operation, resultMap);

            // Touch-point 4: pass session to single-op cb
            await cb({
                category: operation.category,
                data: updateData,
                models,
                isUpdate: true,
                filter: operation.filter,
                modelKey: operation.modelKey,
                session,
            });

            // Defer broadcast side-effect for update
            if (!operation.isMainOperation) {
                run.sideEffects.push({
                    type: "broadcastUpdate",
                    category: operation.category,
                    filter: operation.filter,
                    modelKey: operation.modelKey || operation.category,
                });
            }
        }
    }
}

/**
 * Entries the engine runs: an object with a truthy `type` (the original
 * `!action?.type` skip). Hook configs are trusted developer data; the
 * engine dispatches on `type` only and ignores unknown types.
 */
function isHookActionEntry(entry: unknown): entry is HookAction {
    return isRecord(entry) && Boolean(entry.type);
}

async function runConfigActions<TModels extends HookDbModels = HookDbModels>(
    options: RunConfigActionsOptions<TModels>,
): Promise<RunConfigActionsResult>;
async function runConfigActions<TModels extends HookDbModels = HookDbModels>(
    options: EngineOptions<TModels>,
): Promise<RunConfigActionsResult> {
    const {
        config,
        values,
        changedFields,
        user,
        cb,
        transactionCb,
        models,
        mainOperation,
        broadcastCb,
        executionDepth,
        session,
    } = options;
    const getCb: HookRead = options.getCb;

    const resultValues: Record<string, unknown> =
        checkIfMongooseObjAndReturnIt(values);

    // Two-tier read strategy:
    // committedReadCb — reads existing committed data (fromDbValues, notifications, etc.)
    // constraintReadCb — constraint guards that must see in-flight writes (duplicate check, status transition)
    const committedReadCb = getCb;
    const constraintReadCb: HookRead = session
        ? (args) => getCb({ ...args, session })
        : getCb;

    // Safety check: prevent infinite recursion
    const depth = executionDepth || 0;
    if (depth > 3) {
        throw new Error(
            `Maximum hook execution depth exceeded (limit: 3 levels). This prevents infinite recursion in hook chains.`,
        );
    }

    const actionList: readonly unknown[] = Array.isArray(config) ? config : [];
    if (actionList.length === 0) {
        // If no config but we have a main operation, execute it
        if (mainOperation && cb) {
            const result = await cb({
                category: mainOperation.category,
                data: mainOperation.data,
                models,
            });
            // The inserted document (`addItemToDb`) when the write returned one.
            return { resultValues: isRecord(result) ? result : resultValues, sideEffects: [] };
        }
        return { resultValues, sideEffects: [] };
    }

    // First pass: handle addValue operations and collect database operations
    const run: ActionRun<TModels> = {
        values,
        resultValues,
        user,
        cb,
        getCb,
        committedReadCb,
        constraintReadCb,
        models,
        mainOperation,
        broadcastCb,
        session,
        dbOperations: [],
        sideEffects: [], // Collect side effects to execute AFTER transaction
    };
    const { dbOperations, sideEffects } = run;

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

    for (const entry of actionList) {
        if (!isHookActionEntry(entry)) continue;
        const action = entry;
        if (!passesActionGates(action, resultValues, user, changedFields)) continue;
        if (collectPostCommitOnlyAction(action, sideEffects)) continue;

        // Build the values this config wants to apply/create
        const computed = await buildValuesFromConfig(
            action,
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

        await dispatchHookAction(action, computed, run);
    }

    // Execute database operations
    if (dbOperations.length === 0) {
        return { resultValues, sideEffects };
    }

    // If there are multiple operations OR we have a main operation, use transaction; otherwise, use existing single-item approach
    if ((dbOperations.length > 1 || mainOperation) && transactionCb) {
        await runTransactionalOperations(dbOperations, transactionCb, options, depth, run);
    } else {
        await runSequentialOperations(dbOperations, options, run);
    }

    return { resultValues, sideEffects };
}

type FieldListHookName = "beforeNew" | "beforeUpdate";

/** The config slice `runFieldListHooks` reads (create / update form sections). */
export interface FieldListHooksConfig {
    readonly forms?: {
        readonly create?: { readonly fieldList?: readonly FieldListSection[]; readonly arrayList?: readonly FieldListSection[] } | readonly [];
        readonly update?: { readonly fieldList?: readonly FieldListSection[]; readonly arrayList?: readonly FieldListSection[] };
    };
}

type FieldListForm = NonNullable<NonNullable<FieldListHooksConfig["forms"]>["create" | "update"]>;

/** The `forms.create: []` quirk: an array has no sections. */
function isFormArrayQuirk(form: FieldListForm): form is readonly [] {
    return Array.isArray(form);
}

/** Field-list / array-list sections of a form. */
function readFormSections(form: FieldListForm): FieldListSection[] {
    if (isFormArrayQuirk(form)) return [];
    return [...(form.fieldList || []), ...(form.arrayList || [])];
}

/**
 * Runs hooks declared on fieldList/arrayList sections inside a form config.
 * Wraps runConfigActions — no changes to the hook engine itself.
 *
 * Must be called BEFORE convertArraysToDotNotation so items are still arrays.
 * Mutates `values` in-place via Object.assign on each array item.
 */
async function runFieldListHooks(options: {
    values: Record<string, unknown>;
    cfgForCat: FieldListHooksConfig | null | undefined;
    formName: "create" | "update";
    hookName: FieldListHookName;
    /** Injected as each item's `tenantId` for the section hooks' lookups. */
    tenantId: IdLike | undefined;
    getCb: HookRead;
    models: HookDbModels;
}): Promise<void> {
    const { values, cfgForCat, formName, hookName, tenantId, getCb, models } =
        options;

    const form = cfgForCat?.forms?.[formName];
    if (!form) return;

    // Collect sections from both fieldList and arrayList
    const sections = readFormSections(form);

    for (const section of sections) {
        const hooks = section[hookName];
        if (!hooks || !Array.isArray(hooks) || hooks.length === 0) continue;

        const sectionItems = values[section.name];
        if (!Array.isArray(sectionItems) || sectionItems.length === 0) continue;
        // Sub-document items of a validated array field.
        const items: DataRecord[] = sectionItems;

        for (const item of items) {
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
            const { tenantId: _removed, ...enriched } = resultValues;
            Object.assign(item, enriched);
        }
    }
}

export {
    buildValuesFromConfig,
    runConfigActions,
    runFieldListHooks,
    executeSideEffects,
    interpolateString,
    isHookActionEntry,
};
