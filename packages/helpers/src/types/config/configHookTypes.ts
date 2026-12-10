/**
 * Lifecycle hook actions of a category config, as the hook engine
 * (`@moix197/server-helpers` `runConfigActions` / `executeSideEffects`, the
 * delete route for `deleteItem`) implements them. `HookAction` is a
 * discriminated union on `type`: the engine dispatch can `switch` on it
 * exhaustively (`assertNeverHookAction` in the default branch).
 *
 * Shared rules the engine applies to every action:
 * - an entry without `type` is skipped;
 * - `condition` gates the action on `resultValues` (fallback: user context);
 * - `triggerFields` gates it on the changed fields (update hooks only: other
 *   phases pass no `changedFields`, so the gate never applies there).
 */
import type {
    ConfigKeyValuePath,
    ConfigLiteral,
    ConfigLiteralMap,
    ConfigPathMap,
    ConfigText,
    StatusTransitionMap,
} from "./configCommonTypes";

// ---------------------------------------------------------------------------
// Shared parameters
// ---------------------------------------------------------------------------

/** A literal compared with `===` by a condition. */
export type HookConditionValue = string | number | boolean | null;

/**
 * `path` is read from the working values, then from the user context
 * (`userTenant.role`, ...). `equals` wins when both keys are present.
 */
export type HookCondition =
    | { readonly path: string; readonly equals: HookConditionValue; readonly exists?: undefined; readonly in?: undefined }
    | {
          readonly path: string;
          /** true: run when the value is non-empty (not undefined/null/""/[]); false: when empty. */
          readonly exists: boolean;
          readonly equals?: undefined;
          readonly in?: undefined;
      }
    | {
          readonly path: string;
          /** Run when the value strictly equals (`===`) one entry; an empty list never runs. */
          readonly in: readonly HookConditionValue[];
          readonly equals?: undefined;
          readonly exists?: undefined;
      };

interface HookGates {
    readonly condition?: HookCondition;
    readonly triggerFields?: readonly string[];
}

/** Reads one document and copies values from it (`valuesToUse[].value` -> `key`). */
export interface FromDbLookup {
    /** Category to read; `{field}` placeholders are interpolated (e.g. `"{scope}"`). */
    readonly name: string;
    /** Static filter entries. */
    readonly data?: ConfigLiteralMap;
    /** Filter entries resolved from the working values (`key` <- value at path `value`). */
    readonly dynamicData?: readonly ConfigKeyValuePath[];
    /** Default false: a missing document throws. */
    readonly skipNotFound?: boolean;
    readonly valuesToUse: readonly ConfigKeyValuePath[];
}

/** Enriches each item of `arrayField` with the document whose id is `item[matchKey]`. */
export interface FromDbArrayEnrichment {
    readonly name: string;
    readonly arrayField: string;
    readonly matchKey: string;
    readonly batchLookup?: boolean;
    readonly valuesToUse: readonly ConfigKeyValuePath[];
}

export type FromDbValue = FromDbLookup | FromDbArrayEnrichment;

/**
 * `modifiedValues` entry: `name` (dot paths set nested fields) <- rule result,
 * computed per hook run. Use `now` / `futureDate` for timestamps: a `new
 * Date()` in `staticValues` is evaluated once, at module load.
 */
export type ModifiedValue =
    | {
          readonly name: string;
          readonly rule: "slug" | "dateToYearMonthString";
          readonly valueToUse: string;
          readonly fallbackValueToUse?: string;
      }
    | {
          readonly name: string;
          readonly rule: "appendText";
          readonly valueToUse: string;
          readonly fallbackValueToUse?: string;
          readonly params?: { readonly appendValue?: string };
      }
    | {
          readonly name: string;
          readonly rule: "futureDate";
          /** Days ahead; default 7. */
          readonly params?: { readonly days?: number };
      }
    | {
          readonly name: string;
          /** `systemTenantId` / `systemDefaultPlanId`: explicit env, else the bootstrap-resolved id (per run). */
          readonly rule: "now" | "tokenHash" | "userId" | "systemTenantId" | "systemDefaultPlanId";
      };

export type ModifiedValueRule = ModifiedValue["rule"];

/**
 * Value builders (`buildValuesFromConfig`). Their output is merged into the
 * working values, then used by the action (written by `newItem`, ...).
 */
export interface HookValueBuilders {
    /** Field <- path on the working values; strings with `{...}` are interpolated. */
    readonly insertedItemValues?: ConfigPathMap;
    /** Field <- path on the user context (`userTenant._id`, `userTenant.tenantId._id`, `id` ...). */
    readonly userValues?: ConfigPathMap;
    readonly staticValues?: ConfigLiteralMap;
    readonly modifiedValues?: readonly ModifiedValue[];
    readonly fromDbValues?: readonly FromDbValue[];
}

/** Equality filter: string values naming a field of the item resolve to it, others are literals. */
export type HookItemFilter = { readonly [field: string]: string | number | boolean };

// ---------------------------------------------------------------------------
// Recipients / messages (sendEmail, sendNotification)
// ---------------------------------------------------------------------------

export type HookRecipients =
    /** Members of `scope` (default: item scope / category) for the item. */
    | { readonly type: "members"; readonly scope?: string }
    | { readonly type: "roles"; readonly roles: readonly string[] }
    /** User tenant ids read from item paths (`*` walks arrays: `mentions.*.subjectId`). */
    | { readonly type: "specificUsers"; readonly fields: readonly string[] }
    /** Members of the item at `relationField`; `scope` is a field holding its category, or the category. */
    | { readonly type: "relatedMembers"; readonly relationField: string; readonly scope: string }
    | { readonly type: "self" };

export type HookEmailSendingStrategy = "auto" | "sequential" | "batch" | "queue";

export interface HookEmail {
    readonly template?: "workspaceInvite" | "verification" | "custom";
    /** `{field}` placeholders are interpolated. */
    readonly subject: ConfigText;
    /** HTML with `{field}` placeholders (custom template). */
    readonly body?: ConfigText;
    readonly templateData?: Readonly<Record<string, string>>;
    readonly useBrandedTemplate?: boolean;
    readonly brandingOptions?: {
        readonly appName?: string;
        readonly brandColor?: string;
        readonly showFooterLinks?: boolean;
        readonly footerText?: string;
    };
}

export interface HookNotification {
    readonly title: ConfigText;
    readonly message: ConfigText;
    readonly type?: "info" | "success" | "warning" | "error";
    readonly priority?: "low" | "normal" | "high";
    /** `category` may hold `{field}` placeholders; `itemId` is a path on the item. */
    readonly linkTo: { readonly category: string; readonly itemId: string };
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/** Merge built values into the working values (before hooks: into the write). */
export interface AddValueAction extends HookGates, HookValueBuilders {
    readonly type: "addValue";
}

/**
 * Insert one item into `category` (in the main write's transaction). In
 * `insertedItemValues`, `"_id"` is the main item's id and `"_field"` reads
 * `field` from the working values.
 */
export interface NewItemAction extends HookGates, HookValueBuilders {
    readonly type: "newItem";
    readonly category: string;
    readonly modelKey?: string;
    /** Run the new item's own `afterNew` hooks (depth limit 3). */
    readonly triggerAfterHooks?: boolean;
}

/** Insert one item per entry of an array read from another document. */
export interface NewItemsFromArrayAction extends HookGates, HookValueBuilders {
    readonly type: "newItemsFromArray";
    readonly category: string;
    readonly modelKey?: string;
    readonly triggerAfterHooks?: boolean;
    readonly sourceFromDb: {
        readonly name: string;
        readonly arrayField: string;
        readonly dynamicData?: readonly ConfigKeyValuePath[];
    };
    /** Numeric entry field: insert that many copies of the entry. */
    readonly repeatByField?: string;
    /** Field <- path on the array entry. */
    readonly arrayEntryValues?: ConfigPathMap;
}

interface UpdateItemBase extends HookGates, HookValueBuilders {
    readonly type: "updateItem";
    readonly category: string;
    readonly modelKey?: string;
}

/**
 * Update the item(s) matched by `filter`, or by `{ _id: itemId }`. An
 * unresolvable filter throws (fail closed). `insertedItemValues` ending in
 * `Id` resolve to ids of items inserted by the same hook run.
 */
export type UpdateItemAction =
    | (UpdateItemBase & { readonly filter: HookItemFilter; readonly itemId?: undefined })
    | (UpdateItemBase & { readonly itemId: string; readonly filter?: undefined });

/** Mapping of `customActionHooks` values into a new item (see `convertCustomActionConfig`). */
export interface CustomActionValueMappingDef {
    readonly keyForNewItem: string;
    readonly staticValue?: ConfigLiteral;
    readonly keyToGetValueFrom?: string;
    readonly dynamicVariablesValue?: string;
    readonly useDataFromParent?: boolean;
}

/** Insert an item built from a custom action's mapping (engine-supported; no config uses it yet). */
export interface CustomActionNewItemAction extends HookGates {
    readonly type: "customActionNewItem";
    readonly hookConfig: {
        readonly targetCategory: string;
        readonly valuesToUseForNewItem: readonly CustomActionValueMappingDef[];
    };
}

/** Post-commit email. `handleEmailHook` re-checks `condition` (`isHookConditionMet`) and `triggerFields`. */
export interface SendEmailAction extends HookGates {
    readonly type: "sendEmail";
    readonly recipients: HookRecipients;
    readonly email: HookEmail;
    readonly sendingStrategy?: HookEmailSendingStrategy;
}

/** Post-commit notification job; `fromDbValues` enrich the item inside the worker. */
export interface SendNotificationAction extends HookGates {
    readonly type: "sendNotification";
    readonly recipients: HookRecipients;
    readonly notification: HookNotification;
    readonly fromDbValues?: readonly FromDbLookup[];
}

/** Post-commit: drop live sockets of the user / membership / tenant whose id is at `field`. */
export interface DisconnectRealtimeUserAction extends HookGates {
    readonly type: "disconnectRealtimeUser";
    readonly by: "userId" | "userTenantId" | "tenantId";
    /** Path on the committed item; default `_id`. */
    readonly field?: string;
}

/** Post-commit tenant-wide `scope:refetch` (membership items: only that member). */
export interface BroadcastRefetchAction extends HookGates {
    readonly type: "broadcastRefetch";
    readonly category?: string;
}

/** Post-commit job on `@moix197/queue`; `data` is built like the value builders. */
export interface ScheduleJobAction extends HookGates {
    readonly type: "scheduleJob";
    readonly queueName: string;
    readonly jobName: string;
    /** `{field}` placeholders are interpolated (queue-level dedup). */
    readonly jobId?: string;
    readonly delay?: number;
    readonly priority?: number;
    readonly data?: HookValueBuilders;
}

/**
 * Throw when `maxItems` (default 5) items of `category` already match
 * `scopeFields` (values from the working values, else the user context).
 * The count is always pinned to the caller's server tenant; a missing scope
 * value throws.
 */
export interface ValidateItemsLimitAction extends HookGates {
    readonly type: "validateItemsLimit";
    readonly maxItems?: number;
    readonly scopeFields?: readonly string[];
    /** Model key of the counted items (the config's own model). Never read from item values. */
    readonly category: string;
}

/**
 * Throw `errorMessage` when an item matching `matchFields` exists. String
 * values are paths: `user.` / `userTenant.` read the user context, other
 * strings the working values; non-string values are literals. Every match
 * field is required: an absent or empty value throws (the create is rejected).
 */
export interface PreventDuplicateCreateAction extends HookGates {
    readonly type: "preventDuplicateCreate";
    readonly category: string;
    readonly matchFields: ConfigLiteralMap;
    readonly errorMessage?: string;
}

/** Per-identity fixed-window cap (429 when exceeded, fails closed). */
export interface RateLimitAction extends HookGates {
    readonly type: "rateLimit";
    /** Path on the user context, e.g. `userTenant._id`. */
    readonly keyFrom: string;
    readonly prefix: string;
    readonly limit: number;
    readonly windowMs: number;
}

/**
 * Throw unless `field` (default `status`) may move from the stored value to
 * the new one. The stored doc is read with `lookupFilter` (string values are
 * working-values paths, else literals; default `{ _id }`).
 */
export interface ValidateStatusTransitionAction extends HookGates {
    readonly type: "validateStatusTransition";
    readonly category: string;
    readonly field?: string;
    readonly lookupFilter?: ConfigLiteralMap;
    readonly allowedTransitions: StatusTransitionMap;
    readonly errorMessage?: string;
}

/** Membership hierarchy / last-owner guard (`runMembershipChangeGuard`). */
export interface ValidateMembershipChangeAction extends HookGates {
    readonly type: "validateMembershipChange";
    /** Anything but "delete" runs the update guard. */
    readonly operation?: "update" | "delete";
}

/** Reject `supportedCurrencies` the item's `provider` cannot charge in. */
export interface ValidateProviderCurrencyConstraintAction extends HookGates {
    readonly type: "validateProviderCurrencyConstraint";
}

/** Append a draft version to `versions` atomically (cap `maxVersions`, default 20). */
export interface AtomicVersionCreateAction extends HookGates {
    readonly type: "atomicVersionCreate";
    readonly category?: string;
    /** Model key; default `category`. */
    readonly modelKey?: string;
    readonly maxVersions?: number;
}

/** Before saving `isDefault: true`, unset it on the scope's other items (tenant-pinned). */
export interface EnsureSingleDefaultAction extends HookGates {
    readonly type: "ensureSingleDefault";
    readonly category?: string;
    readonly modelKey?: string;
    readonly scopeFields?: readonly string[];
}

/**
 * afterDelete only: cascade delete in the delete's transaction (delete
 * route, `buildCascadeDeleteFilter`; `runConfigActions` never runs it).
 */
export interface DeleteItemAction {
    readonly type: "deleteItem";
    readonly category: string;
    readonly filter: HookItemFilter;
    readonly modelKey?: string;
}

/** Every hook action the engine implements. Discriminant: `type`. */
export type HookAction =
    | AddValueAction
    | NewItemAction
    | NewItemsFromArrayAction
    | UpdateItemAction
    | CustomActionNewItemAction
    | SendEmailAction
    | SendNotificationAction
    | DisconnectRealtimeUserAction
    | BroadcastRefetchAction
    | ScheduleJobAction
    | ValidateItemsLimitAction
    | PreventDuplicateCreateAction
    | RateLimitAction
    | ValidateStatusTransitionAction
    | ValidateMembershipChangeAction
    | ValidateProviderCurrencyConstraintAction
    | AtomicVersionCreateAction
    | EnsureSingleDefaultAction
    | DeleteItemAction;

export type HookActionType = HookAction["type"];

export type HookActionOfType<TType extends HookActionType> = Extract<HookAction, { type: TType }>;

/** Actions valid in every phase except afterDelete (`deleteItem` is afterDelete-only). */
export type LifecycleHookAction = Exclude<HookAction, DeleteItemAction>;

/** Exhaustiveness check for a `switch (action.type)` over `HookAction`. */
export function assertNeverHookAction(action: never): never {
    throw new Error(`Unhandled hook action: ${JSON.stringify(action)}`);
}
