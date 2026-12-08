/**
 * Types of the config-driven hook engine (`runConfigActions` /
 * `executeSideEffects`) and the callbacks routes inject into it. Hook
 * configs themselves are typed by `@moix197/helpers` (`HookAction`, ...).
 */
import type {
    ClientSession,
    Filter,
    Models,
    TransactionInputOperation,
    TransactionStepResult,
} from "@moix197/db/server";
import type {
    CategoryConfig,
    DataRecord,
    FromDbLookup,
    HookActionOfType,
    HookCondition,
    HookEmail,
    HookNotification,
    HookRecipients,
    IdLike,
} from "@moix197/helpers";
import type { AuthenticatedUserTenant, PopulatedTenant } from "@moix197/auth/src/types";

/**
 * Model registry as read by helpers that only reach models through
 * runtime-checked accessors (`readPropertyStrict` / `assertModelMethod`:
 * recipient and notification helpers, also called by `@moix197/mailer`).
 */
export type HookModelRegistry = Readonly<Record<string, unknown>>;

/**
 * Model registry the engine runs with (`basicModels`; tests: `makeFakeModel()`
 * entries): handed to `@moix197/db` (side effects, `ensureSingleDefault`) and
 * to the injected write callbacks.
 */
export type HookDbModels = Models;

/**
 * The acting membership. Routes pass the `requireUserWithRole` membership
 * (`tenantId` populated); worker / bootstrap paths may carry the raw id.
 */
export type HookUserTenant = Partial<Omit<AuthenticatedUserTenant, "tenantId">> & {
    tenantId?: PopulatedTenant | IdLike;
};

/** `buildUserContext` output: the session token claims plus `userTenant`. */
export type HookUserContext = {
    readonly userTenant?: HookUserTenant;
    readonly [claim: string]: unknown;
};

/** Insert requested by the engine (main operation or a hook-created item). */
export interface HookInsertArgs<TModels = HookDbModels> {
    category: string;
    data: DataRecord;
    models: TModels;
    /** Model registry key when it differs from `category` (e.g. `wedding_videography_tasks` -> `tasks`). */
    modelKey?: string;
    session?: ClientSession;
    isUpdate?: undefined;
}

/** Update requested by an `updateItem` hook (filter already resolved, not tenant-pinned). */
export interface HookUpdateWriteArgs<TModels = HookDbModels> {
    category: string;
    data: DataRecord;
    models: TModels;
    isUpdate: true;
    filter: Filter;
    modelKey?: string;
    session?: ClientSession;
}

export type HookWriteArgs<TModels = HookDbModels> = HookInsertArgs<TModels> | HookUpdateWriteArgs<TModels>;

/** `cb`: performs one engine write; insert results are the created document. */
export type HookWrite<TModels = HookDbModels> = (args: HookWriteArgs<TModels>) => Promise<unknown>;

/** `transactionCb`: runs the collected inserts in one transaction (`addItemsWithTransaction`). */
export type HookTransactionWrite = (
    operations: TransactionInputOperation[],
    session?: ClientSession,
) => Promise<readonly TransactionStepResult[]>;

export interface HookBroadcastArgs {
    category: string;
    itemId: string;
    item: unknown;
    tenantId: string;
}

/** `broadcastCb`: realtime event for an item created / updated by a hook. */
export type HookBroadcast = (args: HookBroadcastArgs) => Promise<void>;

/** Config lookup for recursive `afterNew` hooks (`GetCategoryConfig` satisfies it). */
export type HookConfigLookup = (
    category: string,
    industry?: string,
) => Pick<CategoryConfig, "afterNew"> | undefined;

// ---------------------------------------------------------------------------
// Side effects (collected by runConfigActions, run post-commit by executeSideEffects)
// ---------------------------------------------------------------------------

export interface SendEmailSideEffect {
    type: "sendEmail";
    recipients: HookRecipients;
    email: HookEmail;
    sendingStrategy: HookActionOfType<"sendEmail">["sendingStrategy"];
    condition: HookCondition | undefined;
    triggerFields: readonly string[] | undefined;
}

export interface SendNotificationSideEffect {
    type: "sendNotification";
    recipients: HookRecipients;
    notification: HookNotification;
    fromDbValues: readonly FromDbLookup[] | undefined;
}

export interface DisconnectRealtimeUserSideEffect {
    type: "disconnectRealtimeUser";
    by: HookActionOfType<"disconnectRealtimeUser">["by"];
    field: string;
}

export interface BroadcastRefetchSideEffect {
    type: "broadcastRefetch";
    category?: string;
}

/** Realtime event for an item a hook inserted. */
export interface BroadcastSideEffect {
    type: "broadcast";
    category: string;
    itemId: string;
    item: unknown;
    tenantId: string;
}

/** Realtime event for item(s) a hook updated (re-read after commit). */
export interface BroadcastUpdateSideEffect {
    type: "broadcastUpdate";
    category: string;
    filter: Filter;
    modelKey: string;
}

export interface ScheduleJobSideEffect {
    type: "scheduleJob";
    queueName: string;
    jobName: string;
    jobId: string | undefined;
    delay: number | undefined;
    priority: number | undefined;
    resolvedData: DataRecord;
}

export type HookSideEffect =
    | SendEmailSideEffect
    | SendNotificationSideEffect
    | DisconnectRealtimeUserSideEffect
    | BroadcastRefetchSideEffect
    | BroadcastSideEffect
    | BroadcastUpdateSideEffect
    | ScheduleJobSideEffect;
