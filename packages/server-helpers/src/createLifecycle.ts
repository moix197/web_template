/**
 * Create lifecycle helpers extracted from apps/base-app/src/app/api/create/route.ts.
 *
 * These functions are server-only. They depend on MongoDB sessions, DB operations,
 * lifecycle hook execution, and realtime broadcast. Never import in client code.
 *
 * App-level dependencies (configs, models, DB connection, validation, RBAC guard)
 * are injected via `deps` so this package stays free of `@/` path aliases and
 * any packages that cannot be resolved from the package test environment
 * (e.g. @moix197/validation, @moix197/web_auth — both lack proper exports fields).
 */

import type { UserTenantContext } from "@moix197/helpers/src/types/authContext";
import type { CategoryAccessConfig } from "@moix197/auth/src/types";
import {
  addItemToDb,
  addItemsWithTransaction,
  checkIfItemExistsOnDb,
  getDataFromDb,
  type ClientSession,
  type Models,
  type TransactionInputOperation,
  type VisibilityReadModels,
} from "@moix197/db/server";
import {
  broadcastRealtimeEvent,
  canCreateWithoutActiveTenant,
  type DataRecord,
  type FieldListSection,
  type LifecycleHookAction,
  type ValidatedFieldDef,
} from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import {
  runConfigActions,
  executeSideEffects,
  runFieldListHooks,
} from "@moix197/helpers/server";
import { MongoError, ObjectId } from "mongodb";
import type { Connection as MongooseConnection } from "mongoose";
import { resolveTenantId, buildUserContext, getMembershipTenantId } from "./routeHelpers";
import { updateItemFromHook, type HookWriteModels } from "./hookWrites";
import type { HookBroadcast, HookModelRegistry, HookWrite } from "./hookEngineTypes";
import { callOptionalToString } from "./untypedAccess";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { readSessionRole } from "@moix197/helpers/src/sessionRole";
import { runPostCommit } from "./postCommit";
import { assertParentReferencesReadable, type ParentReadArgs } from "./parentReferenceAccess";
import { buildTenantPinnedRead, type HookRead, type HookReadInput } from "./tenantPinnedRead";
import { idToString } from "@moix197/helpers/src/objectId";
import { trackDuration } from "@moix197/observability/server";

// ---------------------------------------------------------------------------
// assertValidItemsArray
// ---------------------------------------------------------------------------

const MAX_BULK_ITEMS = 100;

/**
 * Validates that `items` is an array of plain objects within the allowed size limit.
 * Throws with a descriptive message on any structural violation.
 *
 * Shared by the bulkCreate route and its tests to avoid duplication.
 */
export function assertValidItemsArray(
  items: unknown,
): asserts items is Record<string, unknown>[] {
  if (!Array.isArray(items)) {
    throw new Error("'items' must be an array");
  }
  if (items.length === 0) {
    throw new Error("'items' must contain at least one item");
  }
  if (items.length > MAX_BULK_ITEMS) {
    throw new Error(
      `'items' exceeds the maximum of ${MAX_BULK_ITEMS} items per request`,
    );
  }
  for (let i = 0; i < items.length; i++) {
    const item: unknown = items[i];
    if (
      item === null ||
      typeof item !== "object" ||
      Array.isArray(item)
    ) {
      throw new Error(
        `Item at index ${i} must be a plain object, got ${
          item === null ? "null" : Array.isArray(item) ? "array" : typeof item
        }`,
      );
    }
  }
}

type CfgWithTenantFlag = Parameters<typeof canCreateWithoutActiveTenant>[0];

/** Field-list sections of a form (hooks on array fields). */
type FormSections = {
  readonly fieldList?: readonly FieldListSection[];
  readonly arrayList?: readonly FieldListSection[];
};

/**
 * The category config slice the create lifecycle reads (the route's config
 * for the category; RBAC fields per `CategoryAccessConfig`).
 * `forms.create: []` is the "no manual creation" quirk.
 */
export type CreateLifecycleConfig = CategoryAccessConfig & {
  readonly requiresActiveTenant?: boolean | null;
  readonly beforeNew?: readonly LifecycleHookAction[];
  readonly afterNew?: readonly LifecycleHookAction[];
  readonly data?: { readonly model?: string; readonly scopeField?: string };
  readonly forms?: {
    readonly create?: (FormSections & { readonly values?: readonly ValidatedFieldDef[] }) | readonly [];
    readonly update?: FormSections;
  };
};

/** The industry's category configs, as `getConfigByCategory` returns them. */
export type CreateLifecycleConfigs<TConfig extends CreateLifecycleConfig = CreateLifecycleConfig> = Readonly<
  Record<string, TConfig | undefined>
>;

type CreateFormDef = NonNullable<NonNullable<CreateLifecycleConfig["forms"]>["create"]>;

/** The `forms.create: []` quirk. */
function isEmptyFormQuirk(form: CreateFormDef): form is readonly [] {
  return Array.isArray(form);
}

/**
 * `forms.create.values` (the create form's fields). `forms.create: []`
 * (invoices) means "no manual creation": the create is rejected.
 */
export function readCreateFormValues(
  cfgForCat: CreateLifecycleConfig | undefined,
  category: string,
): readonly ValidatedFieldDef[] {
  const createForm = cfgForCat?.forms?.create;
  if (createForm && isEmptyFormQuirk(createForm)) {
    throw new Error(`Category "${category}" has no create form: items cannot be created through this endpoint`);
  }
  return createForm?.values ?? [];
}

/**
 * The hook engine's lookup (`getCb`): pinned to the caller's membership tenant,
 * except for bootstrap categories (no tenant exists yet).
 */
function buildHookRead(cfgForCat: CfgWithTenantFlag, userTenant: unknown): HookRead {
  if (canCreateWithoutActiveTenant(cfgForCat)) {
    const read: HookReadInput = checkIfItemExistsOnDb;
    return read;
  }
  // Tenant resolved per read: a membership without a valid tenant fails the lookup, not the setup.
  return (args) => buildTenantPinnedRead(checkIfItemExistsOnDb, getMembershipTenantId(userTenant))(args);
}

/** Parent refs in the final (hook-enriched) values, failing closed on an unresolvable scope. */
async function assertFinalParentReferences(
  cfgForCat: CfgWithTenantFlag,
  values: Record<string, unknown>,
  configs: Record<string, unknown>,
  userToken: unknown,
  userTenant: UserTenantContext | null | undefined,
  models: VisibilityReadModels,
): Promise<void> {
  if (canCreateWithoutActiveTenant(cfgForCat)) return;
  await assertParentReferencesReadable({
    cfgForCat,
    values,
    configs,
    userTenant,
    userToken,
    models,
    strict: true,
    getDataFromDb: (args: ParentReadArgs<VisibilityReadModels>) => getDataFromDb(args),
  });
}

// ---------------------------------------------------------------------------
// Injected dependency types
// ---------------------------------------------------------------------------

/** `TConfig`: the app's category config type, handed back to the route unchanged. */
export interface CreateLifecycleDeps<TConfig extends CreateLifecycleConfig = CreateLifecycleConfig> {
  /** `getConfigByCategory` from `@/data/config/configs` */
  getConfigByCategory: (industry: string | null | undefined) => CreateLifecycleConfigs<TConfig>;
  /**
   * `basicModels` from `@/data/models/models`: every db helper's model surface,
   * plus the helpers `ModelRegistry` view visibility-filtered parent reads use.
   */
  basicModels: Models & VisibilityReadModels;
  /**
   * `connectToDatabase` from `@moix197/db/server` — resolves to the live
   * mongoose `Connection`. The native MongoClient is read off it (`.client`)
   * to start a session; that property is runtime-only and not in mongoose's
   * public type, so consumers narrow it where needed.
   */
  connectToDatabase: () => Promise<MongooseConnection>;
  /**
   * Runs in the write's transaction before anything is read for the `afterNew`
   * hooks or written: the place to write to a record that two creates must not
   * share at the same time (the loser is run again, see `runCreateLifecycle`).
   */
  beforeWrite?: (args: { category: string; values: Readonly<Record<string, unknown>>; session: ClientSession }) => Promise<void>;
  /**
   * `validateValuesFromDataModelAndReturnOnlyValidOnes` from `@moix197/validation`.
   * Injected so this package avoids a direct import of that package, which lacks
   * the `exports` field required for Vite/Vitest module resolution.
   */
  validateValues: (args: {
    configs: CreateLifecycleConfigs<TConfig>;
    category: string;
    values: Record<string, unknown>;
    validFields: readonly ValidatedFieldDef[];
  }) => Record<string, unknown>;
  /**
   * `allowedFieldsForAction` from `@moix197/web_auth/src/server/guard`.
   * Injected for the same reason as `validateValues`. Method syntax: the
   * route passes the membership's industry, `undefined` without a populated
   * tenant, to the guard's `industry: string` (checked bivariantly).
   */
  allowedFieldsForAction(
    cfgForCat: CreateLifecycleConfig | undefined,
    action: "create" | "read" | "update" | "delete",
    roles: { tenantRole?: string; systemRole?: string | null },
    context: {
      categoryName: string;
      industry: string | undefined;
      tenantRoleKey?: string | null;
      parentCategory?: string;
    },
  ): Set<string>;
}

// ---------------------------------------------------------------------------
// Shared request body shape used by single-create and bulk-create routes
// ---------------------------------------------------------------------------

export interface CreateRequestBodyBase {
  category: string;
  data: Record<string, unknown>;
  activeTenant?: { _id?: string };
}

// ---------------------------------------------------------------------------
// resolveContext
// ---------------------------------------------------------------------------

/**
 * Validates field permissions via RBAC, strips disallowed fields, runs
 * `beforeNew` field-list hooks, and returns the resolved context needed
 * by `runCreateLifecycle`.
 *
 * Extracted verbatim from `create/route.ts`; DI replaces `@/` imports
 * and the two packages that cannot be resolved in the package test env.
 */
export async function resolveContext<TConfig extends CreateLifecycleConfig>(
  body: CreateRequestBodyBase,
  userToken: unknown,
  userTenant: UserTenantContext | null | undefined,
  deps: CreateLifecycleDeps<TConfig>,
) {
  const { getConfigByCategory, validateValues, allowedFieldsForAction } = deps;

  const activeTenantConfigs = getConfigByCategory(
    userTenant?.tenantId?.industry || null,
  );
  const cfgForCat = activeTenantConfigs[body.category];

  // Option B: canCreateWithoutActiveTenant replaces 3 drifting inline string checks.
  // assertTenantActive call sites in other routes are untouched.
  // Without an active tenant the guard may have checked no membership: the client's id is never used.
  const activeTenantId = canCreateWithoutActiveTenant(cfgForCat)
    ? undefined
    : body?.activeTenant?._id ?? body?.data?.tenantId;
  // Unchecked here: the route guard resolves the same value and only accepts an ObjectId string.
  const tenantId: { tenantId?: string } = activeTenantId
    ? { tenantId: activeTenantId as string }
    : {};

  // Unchecked client value: allowedFieldsForAction only uses it as an own-key lookup.
  const parentCategory = body.data?.scope as string | undefined;
  const allowed = allowedFieldsForAction(
    cfgForCat,
    "create",
    {
      tenantRole: userTenant?.role,
      systemRole: readSessionRole(userToken),
    },
    {
      categoryName: body.category,
      industry: userTenant?.tenantId?.industry,
      tenantRoleKey: userTenant?.role,
      parentCategory,
    },
  );

  const allFormFields = readCreateFormValues(cfgForCat, body.category);
  const filteredFormFields = allFormFields.filter((f) =>
    allowed.has(f.name),
  );

  const validatedValues = validateValues({
    configs: activeTenantConfigs,
    category: body.category,
    values: body.data,
    validFields: filteredFormFields,
  });

  // Client-set parent refs (scopeId, hook target ids) must be readable by the caller.
  // Early check before any hook reads; runCreateLifecycle re-checks the final values.
  if (!canCreateWithoutActiveTenant(cfgForCat)) {
    await assertParentReferencesReadable({
      cfgForCat,
      values: validatedValues,
      configs: activeTenantConfigs,
      userTenant,
      userToken,
      models: deps.basicModels,
      getDataFromDb: (args: ParentReadArgs<VisibilityReadModels>) => getDataFromDb(args),
    });
  }

  await runFieldListHooks({
    values: validatedValues,
    cfgForCat,
    formName: "create",
    hookName: "beforeNew",
    tenantId: tenantId.tenantId || userTenant?.tenantId?._id,
    getCb: buildHookRead(cfgForCat, userTenant),
    models: deps.basicModels,
  });

  // For bootstrap categories (requiresActiveTenant: false), no active tenant exists yet.
  // "" is safe downstream: buildHookBroadcastCallback uses `|| ""` fallback; secureBroadcast
  // resolves to a harmless empty-room string. Confirmed via grep of buildHookBroadcastCallback
  // and broadcastItemEvent in packages/server-helpers/src/.
  const webhookTenantId = canCreateWithoutActiveTenant(cfgForCat)
    ? ""
    : resolveTenantId(body.activeTenant, userTenant, tenantId.tenantId);

  return {
    activeTenantConfigs,
    cfgForCat,
    validatedValues,
    tenantId,
    webhookTenantId,
  };
}

// ---------------------------------------------------------------------------
// buildHookBroadcastCallback
// ---------------------------------------------------------------------------

/**
 * Returns a callback used by `runConfigActions` to emit realtime events
 * for items created as side-effects of lifecycle hooks (e.g. a `newItem`
 * hook that creates a related record).
 *
 * Extracted verbatim from `create/route.ts`.
 */
export function buildHookBroadcastCallback(
  activeTenantConfigs: CreateLifecycleConfigs,
  webhookTenantId: string,
): HookBroadcast {
  return async (args) => {
    const hookCategoryConfig = activeTenantConfigs[args.category];
    const scopeField = hookCategoryConfig?.data?.scopeField;
    const scopeOwner = scopeField ? readProperty(args.item, scopeField) : undefined;
    if (scopeField && scopeOwner) {
      await broadcastRealtimeEvent({
        event: "category:itemCreated",
        category: args.category,
        itemId: args.itemId,
        item: args.item,
        tenantId: args.tenantId || webhookTenantId || "",
        // Sent as JSON: an ObjectId owner serializes to the same id string.
        targetUserTenantId: callOptionalToString(scopeOwner),
      });
    } else {
      await secureBroadcast({
        event: "category:itemCreated",
        category: args.category,
        itemId: args.itemId,
        tenantId: args.tenantId || webhookTenantId || "",
      });
    }
  };
}

// ---------------------------------------------------------------------------
// buildOperationCallback
// ---------------------------------------------------------------------------

/**
 * Returns the `cb` passed to `runConfigActions`. Dispatches to
 * `addItemToDb` or `updateItemFromHook` based on `args.isUpdate`. Hook
 * updates use the hook's full filter pinned to `tenantId` (the caller's
 * membership tenant) for tenant-scoped models.
 *
 * Accepts an optional MongoDB session so all writes inside a lifecycle
 * run within the same transaction.
 */
export function buildOperationCallback(
  routeSession?: ClientSession,
  tenantId?: string,
): HookWrite<HookWriteModels> {
  return async (args) => {
    const session = args.session ?? routeSession;
    if (args.isUpdate) {
      return await updateItemFromHook({ ...args, session }, tenantId);
    } else {
      return await addItemToDb({ ...args, session });
    }
  };
}

// ---------------------------------------------------------------------------
// runCreateLifecycle
// ---------------------------------------------------------------------------

export interface RunCreateLifecycleParams<TConfig extends CreateLifecycleConfig = CreateLifecycleConfig> {
  body: CreateRequestBodyBase;
  userToken: unknown;
  userTenant: UserTenantContext | null | undefined;
  cfgForCat: TConfig | undefined;
  validatedValues: Record<string, unknown>;
  /** `{ tenantId }` merged into the values (empty for bootstrap categories). */
  tenantId: { tenantId?: string };
  broadcastCallback: HookBroadcast;
  deps: CreateLifecycleDeps<TConfig>;
}

/**
 * Runs the full create lifecycle for a single item:
 *   1. `beforeNew` hooks (read-only: validation + value enrichment)
 *   2. `afterNew` hooks (write: main insert + related items)
 *   3. Transaction commit
 *   4. Post-commit side-effects (emails, broadcasts, notifications)
 *
 * Returns the inserted document (the `afterNew` run's `resultValues`).
 *
 * MongoDB aborts a transaction that meets another one on the same record; nothing
 * was written then and no side effect ran, so the create is simply run again.
 */
export async function runCreateLifecycle<TConfig extends CreateLifecycleConfig>(
  params: RunCreateLifecycleParams<TConfig>,
): Promise<DataRecord> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await runCreateOnce(params);
    } catch (error) {
      if (attempt >= MAX_CREATE_ATTEMPTS || !isWriteConflict(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, conflictDelayMs(attempt)));
    }
  }
}

const MAX_CREATE_ATTEMPTS = 8;

/** Doubles up to about a second; random, so that the losers do not meet again. */
const conflictDelayMs = (attempt: number) => Math.min(1000, 25 * 2 ** attempt) * (0.5 + Math.random() / 2);

function isWriteConflict(error: unknown): boolean {
  return error instanceof MongoError && error.hasErrorLabel("TransientTransactionError");
}

async function runCreateOnce<TConfig extends CreateLifecycleConfig>({
  body,
  userToken,
  userTenant,
  cfgForCat,
  validatedValues,
  tenantId,
  broadcastCallback,
  deps,
}: RunCreateLifecycleParams<TConfig>): Promise<DataRecord> {
  const { getConfigByCategory, basicModels, connectToDatabase } = deps;

  const userContext = buildUserContext(userToken, userTenant);
  const hookRead = buildHookRead(cfgForCat, userTenant);
  const getConfigByCategoryCb = (category: string, industry?: string) => {
    const configs = getConfigByCategory(
      industry || userTenant?.tenantId?.industry,
    );
    return configs[category];
  };

  // Create a single session for the entire lifecycle (atomic transaction)
  const { client } = await connectToDatabase();
  const session = client.startSession();

  try {
    session.startTransaction({
      readConcern: { level: "snapshot" },
      writeConcern: { w: "majority" },
    });

    const beforeNewResult = await trackDuration(
      "runConfigActions:beforeNew",
      () =>
        runConfigActions({
          config: cfgForCat?.beforeNew,
          values: { ...validatedValues, ...tenantId },
          user: userContext,
          getCb: hookRead,
          models: basicModels,
          broadcastCb: broadcastCallback,
          getConfigByCategoryCb,
          // No session — beforeNew is read-only (validation + value enrichment)
        }),
      { meta: { category: body.category, hookType: "beforeNew" } },
    );
    const finalValues = beforeNewResult.resultValues;
    const beforeNewSideEffects = beforeNewResult.sideEffects;

    // beforeNew may set scope/scopeId (e.g. addValue scope: "projects"): check what gets written.
    await assertFinalParentReferences(
      cfgForCat,
      finalValues,
      getConfigByCategory(userTenant?.tenantId?.industry || null),
      userToken,
      userTenant,
      basicModels,
    );

    await deps.beforeWrite?.({ category: body.category, values: finalValues, session });

    const modelKey = cfgForCat?.data?.model;
    const preGeneratedId = new ObjectId();
    const finalValuesWithId = { ...finalValues, _id: preGeneratedId };
    const operationCallback = buildOperationCallback(
      session,
      idToString(userTenant?.tenantId),
    );

    const afterNewResult = await trackDuration(
      "runConfigActions:afterNew",
      () =>
        runConfigActions({
          config: cfgForCat?.afterNew,
          values: finalValuesWithId,
          user: userContext,
          cb: operationCallback,
          transactionCb: (operations: TransactionInputOperation[], sess?: ClientSession | null) =>
            addItemsWithTransaction({
              operations,
              models: basicModels,
              session: sess ?? session,
            }),
          getCb: hookRead,
          models: basicModels,
          mainOperation: {
            type: "insert",
            category: body.category,
            data: finalValuesWithId,
            modelKey,
          },
          broadcastCb: broadcastCallback,
          getConfigByCategoryCb,
          session,
        }),
      { meta: { category: body.category, hookType: "afterNew" } },
    );
    const insertedItem = afterNewResult.resultValues;
    const afterNewSideEffects = afterNewResult.sideEffects;

    await session.commitTransaction();

    // Side-effects execute AFTER commit (broadcasts, emails, jobs); a failure
    // must neither abort the committed transaction nor fail the request.
    const allSideEffects = [...beforeNewSideEffects, ...afterNewSideEffects];
    if (allSideEffects.length > 0) {
      await runPostCommit("afterNew side effects", () =>
        executeSideEffects(allSideEffects, {
          itemData: insertedItem,
          user: userContext,
          models: basicModels,
          broadcastCb: broadcastCallback,
        }),
      );
    }

    return insertedItem;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
}
