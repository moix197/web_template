/**
 * Single-item update path shared by /api/update and /api/bulkUpdate, so both
 * enforce the same checks: tenant active, tenant + data-scope item filter,
 * field permissions, membership permission, update hooks and access mirroring.
 */
import { abortTransaction } from "@moix197/db/utils/abortTransaction";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import {
  updateItemFromDb,
  addItemToDb,
  addItemsWithTransaction,
  checkIfItemExistsOnDb,
  connectToDatabase,
  getDataFromDb,
  type ClientSession,
  type TransactionInputOperation,
} from "@moix197/db/server";
import type { AuthenticatedUserTenant, CategoryAccessConfig, VerifiedSessionUser } from "@moix197/auth/src/types";
import { getConfigByCategory } from "@/data/config/configs";
import { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import {
  broadcastRealtimeEvent,
  resolveTenantTimezone,
  isObjectIdString,
  idToString,
  readProperty,
  type DataRecord,
  type UpdateFormDef,
  type ValidatedFieldDef,
} from "@moix197/helpers";
import type { AccessMirroringCategoryConfig } from "@moix197/helpers/src/accessMirroringHooks";
import type { MirrorableDocument } from "@moix197/helpers/src/accessMirroring";
import type { MirroringScopeConfig } from "@moix197/helpers/src/membershipOperations";
import { redactWriteOnlyFields } from "@moix197/helpers/src/writeOnlyFields";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { requireRouteUserTenant } from "@/lib/routeContext";
import { applyWriteOnlyValues, omitWriteOnlyPaths } from "./writeOnlyValues";
import { assertNotChangedMeanwhile } from "./changedMeanwhile";
import { assertWorkspaceWritable } from "@/lib/workspaceWritable";
import { requireCategoryConfig } from "@/lib/requireCategoryConfig";
import { assertChangeable } from "@/lib/keptRecords";
import { runConfigActions, executeSideEffects, runFieldListHooks } from "@moix197/helpers/server";
import { runAccessMirroringHook } from "@moix197/helpers/src/accessMirroringHooks";
import {
  resolveTenantId,
  buildUserContext,
  broadcastItemEvent,
  buildReadableItemFilter,
  buildTenantItemFilter,
  updateItemFromHook,
  runPostCommit,
  assertParentReferencesReadable,
  buildTenantPinnedRead,
  getMembershipTenantId,
  listValidatedChangedFields,
  type HookRead,
  type HookWriteModels,
  type CallerVisibility,
  type ScopedItemFilter,
} from "@moix197/server-helpers";
import type { HookBroadcast, HookUserContext, HookWrite } from "@moix197/server-helpers/src/hookEngineTypes";
import { callOptionalToString } from "@moix197/server-helpers/src/untypedAccess";
import { retryOnWriteConflict } from "@moix197/server-helpers/src/writeConflict";
import { trackDuration } from "@moix197/observability/server";

export interface UpdateRequestBody {
  category: string;
  /** Client value: `updateItemForCaller` refuses anything but an ObjectId string. */
  id: unknown;
  data: Record<string, unknown>;
  activeTenant?: { _id?: string };
}

type CheckedUpdateBody = UpdateRequestBody & { id: string };

function hasItemId(body: UpdateRequestBody): body is CheckedUpdateBody {
  return isObjectIdString(body?.id);
}

const SKIPPED_CATEGORIES = ["tenants", "users", "userTenants"];

type ItemFilter = ScopedItemFilter;

type CallerToken = VerifiedSessionUser | undefined;
type CallerMembership = AuthenticatedUserTenant | null | undefined;

/** The category config slice the update path reads (this and hook / parent categories). */
type UpdateCategoryConfig = CategoryAccessConfig &
  AccessMirroringCategoryConfig &
  MirroringScopeConfig & {
    readonly requireMembershipToUpdate?: boolean;
    readonly broadcastOnUpdate?: boolean;
    readonly data?: { readonly model?: string; readonly scope?: string; readonly scopeField?: string };
    readonly forms?: {
      readonly update?: Omit<UpdateFormDef, "values"> & { readonly values?: readonly ValidatedFieldDef[] };
    };
  };

/** The stored item being updated (`scope`: parent category of scope-based items). */
type CurrentItem = DataRecord & { scope?: string };

/** The industry's category configs, as `getConfigByCategory` returns them. */
type UpdateCategoryConfigs = Readonly<Record<string, UpdateCategoryConfig | undefined>>;

/** Hook lookups (fromDbValues, guards) by ids from item values stay in the caller's tenant. */
function buildHookRead(userTenant: unknown): HookRead {
  return buildTenantPinnedRead(checkIfItemExistsOnDb, getMembershipTenantId(userTenant));
}

/**
 * Updates one item as the caller; returns the updated document. `visibility`:
 * the caller's read visibility for the category, precomputed once by bulkUpdate;
 * with it the result is only the id + written values (no per-id response read).
 * An update that meets another write of the same item is run again, from the
 * checks on; a value the other one saved is never overwritten unseen (409).
 */
export async function updateItemForCaller(
  body: UpdateRequestBody,
  userToken: CallerToken,
  userTenant: CallerMembership,
  visibility?: CallerVisibility,
): Promise<DataRecord> {
  let firstSeen: CurrentItem | undefined;
  return retryOnWriteConflict(() =>
    updateItemOnce(body, userToken, userTenant, visibility, (item) => (firstSeen ??= item)),
  );
}

async function updateItemOnce(
  body: UpdateRequestBody,
  userToken: CallerToken,
  userTenant: CallerMembership,
  visibility: CallerVisibility | undefined,
  /** Returns the item as the first attempt read it. */
  rememberFirst: (item: CurrentItem) => CurrentItem,
): Promise<DataRecord> {
  // Ids must be plain ObjectId strings: an object here would act as a query operator.
  if (!hasItemId(body)) {
    throw new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 });
  }
  assertWorkspaceWritable(userTenant, body.category, SKIPPED_CATEGORIES);
  const activeTenantConfigs: UpdateCategoryConfigs = getConfigByCategory(userTenant?.tenantId?.industry);
  const cfgForCat = requireCategoryConfig(activeTenantConfigs, body.category);
  const modelKey = cfgForCat.data?.model;
  assertChangeable(body.category, modelKey);
  // Every read and write is pinned to the caller's membership tenant, data
  // scope and read visibility: an item the caller can't read looks missing.
  const itemFilter = await buildReadableItemFilter({
    category: body.category,
    id: body.id,
    cfgForCat,
    userTenant,
    userToken,
    models: basicModels,
    visibility,
  });
  // Server-side effects (hooks, access mirroring, events) follow the item even
  // when the update moves it out of the caller's data scope.
  const trustedFilter = buildTenantItemFilter({
    category: body.category,
    id: body.id,
    tenantId: getMembershipTenantId(userTenant),
    userId: userToken?.id,
  });
  const currentItem = await findItemOrThrow(body.category, itemFilter, modelKey);
  const seenItem = rememberFirst(currentItem);
  const { validatedValues, webhookTenantId, changedFields } = await resolveContext(
    body,
    userToken,
    userTenant,
    { activeTenantConfigs, cfgForCat, currentItem },
  );
  await assertMembershipPermission(cfgForCat, userTenant, body, currentItem);
  const broadcastCallback = buildHookBroadcastCallback(
    activeTenantConfigs,
    webhookTenantId,
  );
  const { serverDoc, callerDoc } = await runUpdateLifecycle({
    body,
    userToken,
    userTenant,
    cfgForCat,
    activeTenantConfigs,
    validatedValues,
    changedFields,
    modelKey,
    itemFilter,
    trustedFilter,
    currentItem,
    seenItem,
    broadcastCallback,
    // bulkUpdate (precomputed visibility) discards the doc: no per-id rebuild.
    buildCallerFilterAfterWrite: visibility
      ? null
      : () => buildReadableItemFilter({
          category: body.category,
          id: body.id,
          cfgForCat,
          userTenant,
          userToken,
          models: basicModels,
        }),
  });
  await broadcastItemEvent({
    event: "category:itemUpdated",
    category: body.category,
    itemId: body.id,
    tenantId: webhookTenantId,
    cfgForCat,
    item: redactWriteOnlyFields(serverDoc ?? callerDoc, cfgForCat),
    patch: omitWriteOnlyPaths(validatedValues, cfgForCat),
  });
  return callerDoc;
}

// Out-of-tenant and out-of-scope items look the same as missing ones.
async function findItemOrThrow(
  category: string,
  itemFilter: ItemFilter,
  modelKey: string | undefined,
) {
  const item = await checkIfItemExistsOnDb<CurrentItem>({
    category,
    data: { ...itemFilter },
    models: basicModels,
    modelKey,
    skipNotFound: true,
  });
  if (!item) {
    throw new UserFacingError({ key: "errors.itemNotFound", statusCode: 404 });
  }
  return item;
}

async function resolveContext(
  body: CheckedUpdateBody,
  userToken: CallerToken,
  userTenant: CallerMembership,
  {
    activeTenantConfigs,
    cfgForCat,
    currentItem,
  }: { activeTenantConfigs: UpdateCategoryConfigs; cfgForCat: UpdateCategoryConfig | undefined; currentItem: CurrentItem },
) {
  // Resolved: the item lookup pinned to the membership tenant already ran.
  const member = requireRouteUserTenant({ userTenant });
  // Scope-based field permissions only apply to membership/related categories.
  const needsItemScope =
    cfgForCat?.requireMembershipToUpdate ||
    cfgForCat?.data?.scope === "related";
  const itemScope: string | undefined = needsItemScope
    ? currentItem?.scope
    : undefined;

  const allowed = allowedFieldsForAction(
    cfgForCat,
    "update",
    { tenantRole: userTenant?.role, systemRole: userToken?.role },
    {
      categoryName: body.category,
      industry: member.tenantId.industry,
      tenantRoleKey: userTenant?.role,
      parentCategory: itemScope, // for scope-based permissions
    },
  );

  const allDefs = cfgForCat?.forms?.update?.values ?? [];
  const filteredDefs = allDefs.filter((f) => allowed.has(f.name));

  const validated = validateValuesFromDataModelAndReturnOnlyValidOnes({
    configs: activeTenantConfigs,
    category: body.category,
    values: body.data,
    validFields: filteredDefs,
    valueType: "update",
    // Re-anchor date-with-time fields to the tenant's live IANA timezone at save.
    // userTenant.tenantId is populated via requireUserWithRole's populate: { path: "tenantId" }.
    tenantTimezone: resolveTenantTimezone(userTenant?.tenantId),
  });

  // A changed parent ref (scopeId, hook target id) must be readable by the caller.
  await assertParentReferencesReadable({
    cfgForCat,
    values: validated,
    currentItem,
    configs: activeTenantConfigs,
    userTenant,
    userToken,
    models: basicModels,
    getDataFromDb,
  });

  await runFieldListHooks({
    values: validated,
    cfgForCat,
    formName: "update",
    hookName: "beforeUpdate",
    tenantId: userTenant?.tenantId?._id,
    getCb: buildHookRead(userTenant),
    models: basicModels,
  });

  const validatedValues = applyWriteOnlyValues(convertArraysToDotNotation(validated, cfgForCat), cfgForCat);

  // Hook triggerFields gate on what will actually be written: a key that
  // validation or field permissions stripped must not fire a hook.
  const changedFields = listValidatedChangedFields(body.data, validated);
  const webhookTenantId = resolveTenantId(body.activeTenant, userTenant);

  return { validatedValues, webhookTenantId, changedFields };
}

async function assertMembershipPermission(
  cfgForCat: UpdateCategoryConfig | undefined,
  callerMembership: CallerMembership,
  body: CheckedUpdateBody,
  currentItem: DataRecord,
) {
  if (!cfgForCat?.requireMembershipToUpdate) return;
  // Resolved: the item lookup pinned to the membership tenant already ran.
  const userTenant = requireRouteUserTenant({ userTenant: callerMembership });

  const hasPermission = await checkUpdatePermission({
    userId: userTenant._id.toString(),
    category: body.category,
    itemId: body.id,
    tenantId: userTenant.tenantId._id.toString(),
    models: basicModels,
    item: currentItem,
    userRole: userTenant.role,
    industry: userTenant.tenantId.industry,
  });

  if (!hasPermission) {
    throw new UserFacingError({ key: "errors.notAssignedToItem", statusCode: 403 });
  }
}

function buildHookBroadcastCallback(
  activeTenantConfigs: UpdateCategoryConfigs,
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

// Handles insert/update dispatch for afterUpdate hooks. Hook updates run with
// the hook's full filter, pinned to the caller's tenant (updateItemFromHook).
function buildUpdateOperationCallback(
  tenantId: string | undefined,
  routeSession?: ClientSession,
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

// Handles insert/update dispatch for triggerParentHooks — also runs access mirroring for created items
function buildParentHookOperationCallback(
  activeTenantConfigs: UpdateCategoryConfigs,
  tenantId: string | undefined,
  routeSession?: ClientSession,
): HookWrite<HookWriteModels> {
  return async (args) => {
    const session = args.session ?? routeSession;
    if (args.isUpdate) {
      return await updateItemFromHook({ ...args, session }, tenantId);
    } else {
      const inserted = await addItemToDb<MirrorableDocument>({ ...args, session });
      const hookCategoryConfig = activeTenantConfigs[args.category];
      await runAccessMirroringHook(
        "create",
        inserted,
        args.category,
        hookCategoryConfig,
        basicModels,
        undefined,
        undefined,
        activeTenantConfigs,
      ).catch((err: unknown) =>
        console.error(
          `Failed to run access mirroring for hook-created ${args.category}:`,
          err,
        ),
      );
      return inserted;
    }
  };
}

async function runUpdateLifecycle({
  body,
  userToken,
  userTenant,
  cfgForCat,
  activeTenantConfigs,
  validatedValues,
  changedFields,
  modelKey,
  itemFilter,
  trustedFilter,
  currentItem,
  seenItem,
  broadcastCallback,
  buildCallerFilterAfterWrite,
}: {
  body: CheckedUpdateBody;
  userToken: CallerToken;
  userTenant: CallerMembership;
  cfgForCat: UpdateCategoryConfig | undefined;
  activeTenantConfigs: UpdateCategoryConfigs;
  validatedValues: DataRecord;
  changedFields: string[];
  modelKey: string | undefined;
  itemFilter: ItemFilter;
  trustedFilter: TrustedItemFilter;
  currentItem: DataRecord;
  /** The item when the request first read it. */
  seenItem: DataRecord;
  broadcastCallback: HookBroadcast;
  /** Caller filter rebuilt after the write for the response read; null = answer with written values. */
  buildCallerFilterAfterWrite: (() => Promise<ItemFilter>) | null;
}): Promise<UpdatedDocs> {
  const userContext = buildUserContext(userToken, userTenant);

  // Create a single session for the entire update lifecycle (atomic transaction)
  const { client } = await connectToDatabase();
  const session = client.startSession();

  try {
    session.startTransaction({
      readConcern: { level: "snapshot" },
      writeConcern: { w: "majority" },
    });

    const beforeUpdateResult = await trackDuration(
      "runConfigActions:beforeUpdate",
      () => runConfigActions({
        config: cfgForCat?.forms?.update?.beforeUpdate,
        values: { ...validatedValues, _id: body.id, tenantId: userTenant?.tenantId?._id },
        changedFields,
        user: userContext,
        getCb: buildHookRead(userTenant),
        models: basicModels,
        broadcastCb: broadcastCallback,
        // In the transaction: validation reads see it and race-sensitive guards
        // (last active owner) lock the documents they depend on.
        session,
      }),
      { meta: { category: body.category, hookType: "beforeUpdate" } },
    );
    const finalValues = beforeUpdateResult.resultValues;
    const beforeUpdateSideEffects = beforeUpdateResult.sideEffects;

    // beforeUpdate may set scope/scopeId: check what gets written, failing closed.
    await assertParentReferencesReadable({
      cfgForCat,
      values: finalValues,
      currentItem,
      configs: activeTenantConfigs,
      userTenant,
      userToken,
      models: basicModels,
      getDataFromDb,
      strict: true,
    });

    const oldDoc = await checkIfItemExistsOnDb<MirrorableDocument>({
      category: body.category,
      data: { ...itemFilter },
      models: basicModels,
      modelKey,
      session,
      skipNotFound: true,
    });
    // Deleted, or out of the caller's reach, since the first read.
    if (!oldDoc) throw new UserFacingError({ key: "errors.itemNotFound", statusCode: 404 });
    assertNotChangedMeanwhile(seenItem, oldDoc, validatedValues);

    await updateItemFromDb({
      id: body.id,
      category: body.category,
      data: finalValues,
      models: basicModels,
      modelKey,
      filterValues: { ...itemFilter },
      session,
    });

    let updatedDoc: MirrorableDocument | null | undefined = null;
    const allSideEffects = [...beforeUpdateSideEffects];

    const afterUpdateHooks = cfgForCat?.forms?.update?.afterUpdate;
    if (afterUpdateHooks) {
      const afterUpdateDoc: MirrorableDocument | null = await checkIfItemExistsOnDb({
        category: body.category,
        data: { ...trustedFilter },
        models: basicModels,
        modelKey,
        session,
      });
      updatedDoc = afterUpdateDoc;

      if (afterUpdateDoc) {
        const operationCallback = buildUpdateOperationCallback(
          idToString(userTenant?.tenantId),
          session,
        );
        const afterUpdateResult = await trackDuration(
          "runConfigActions:afterUpdate",
          () => runConfigActions({
            config: afterUpdateHooks,
            values: afterUpdateDoc,
            changedFields,
            user: userContext,
            cb: operationCallback,
            transactionCb: (operations: TransactionInputOperation[], sess?: ClientSession | null) =>
              addItemsWithTransaction({ operations, models: basicModels, session: sess ?? session }),
            getCb: buildHookRead(userTenant),
            models: basicModels,
            broadcastCb: broadcastCallback,
            session,
          }),
          { meta: { category: body.category, hookType: "afterUpdate" } },
        );
        allSideEffects.push(...afterUpdateResult.sideEffects);
      }
    }

    await session.commitTransaction();

    // Side-effects execute AFTER commit; a failure is logged and must neither
    // abort the committed transaction nor fail the request.
    const reloadUpdatedDoc = async (): Promise<MirrorableDocument> => {
      const doc: MirrorableDocument | null = await checkIfItemExistsOnDb({
        category: body.category,
        data: { ...trustedFilter },
        models: basicModels,
        modelKey,
      });
      // Unreachable: without skipNotFound a missing item already threw.
      if (!doc) throw new Error("The item doesn't exists, please contact a system admin");
      return doc;
    };
    if (allSideEffects.length > 0) {
      await runPostCommit("afterUpdate side effects", async () => {
        if (!updatedDoc) updatedDoc = await reloadUpdatedDoc();
        await executeSideEffects(allSideEffects, {
          itemData: updatedDoc,
          changedFields,
          user: userContext,
          models: basicModels,
          broadcastCb: broadcastCallback,
        });
      });
    }

    if (!updatedDoc) {
      updatedDoc = await runPostCommit("reload updated item", reloadUpdatedDoc);
    }
    if (!updatedDoc) {
      logReloadAfterCommitFailed(body, getMembershipTenantId(userTenant));
      return { serverDoc: null, callerDoc: committedItemFallback(body.id, finalValues) };
    }

    await runAccessMirroringHook(
      "update",
      updatedDoc,
      body.category,
      cfgForCat,
      basicModels,
      Object.keys(validatedValues),
      oldDoc,
      activeTenantConfigs,
    ).catch((err: unknown) =>
      console.error(
        `Failed to run access mirroring hook for ${body.category}:`,
        err,
      ),
    );

    await runTriggerParentHooks({
      body,
      userContext,
      cfgForCat,
      activeTenantConfigs,
      changedFields,
      updatedDoc,
      broadcastCallback,
    }).catch((err: unknown) =>
      console.error(`Failed to run parent hooks for ${body.category}:`, err),
    );

    const callerDoc = await resolveCallerDoc({
      body,
      buildCallerFilter: buildCallerFilterAfterWrite,
      trustedFilter,
      serverDoc: updatedDoc,
      modelKey,
      writtenValues: finalValues,
      tenantId: getMembershipTenantId(userTenant),
    });
    return { serverDoc: updatedDoc, callerDoc };
  } catch (error) {
    await abortTransaction(session);
    throw error;
  } finally {
    session.endSession();
  }
}

type TrustedItemFilter = ReturnType<typeof buildTenantItemFilter>;

/** serverDoc feeds server-side effects; callerDoc is what the caller may see. */
interface UpdatedDocs {
  serverDoc: Record<string, unknown> | null;
  callerDoc: Record<string, unknown>;
}

/**
 * The document returned to the caller stays within their data scope and read
 * visibility: when the update moved the item out of it (reassigned to another
 * member, or access mirroring removed the caller's own membership), the caller
 * gets only the id + the values they wrote, never the full document. The
 * visibility is rebuilt AFTER the write: the pre-write snapshot would still
 * list a membership the update just removed.
 */
async function resolveCallerDoc({
  body,
  buildCallerFilter,
  trustedFilter,
  serverDoc,
  modelKey,
  writtenValues,
  tenantId,
}: {
  body: CheckedUpdateBody;
  buildCallerFilter: (() => Promise<ItemFilter>) | null;
  trustedFilter: TrustedItemFilter;
  serverDoc: Record<string, unknown>;
  modelKey: string | undefined;
  writtenValues: Record<string, unknown>;
  tenantId: string;
}): Promise<Record<string, unknown>> {
  if (!buildCallerFilter) return committedItemFallback(body.id, writtenValues);
  // undefined = the rebuild failed (runPostCommit logged it): fail closed.
  const itemFilter = await runPostCommit("rebuild caller filter after update", buildCallerFilter);
  if (!itemFilter) return committedItemFallback(body.id, writtenValues);
  const hasScopeConstraint = Object.keys(itemFilter).some((key) => !(key in trustedFilter));
  if (!hasScopeConstraint) return serverDoc;
  // null = out of the caller's scope now; undefined = the read failed (runPostCommit logged it).
  const visible = await runPostCommit("reload updated item in caller scope", () =>
    checkIfItemExistsOnDb({
      category: body.category,
      data: { ...itemFilter },
      models: basicModels,
      modelKey,
      skipNotFound: true,
    }),
  );
  if (visible) return visible;
  if (visible === null) {
    console.info(
      "[update] item no longer visible to caller after update; side effects ran, returning written values",
      { category: body.category, itemId: body.id, tenantId },
    );
  }
  return committedItemFallback(body.id, writtenValues);
}

/** The update committed but its reload failed: post-commit hooks that need the document are skipped. */
function logReloadAfterCommitFailed(body: CheckedUpdateBody, tenantId: string | undefined): void {
  console.error(
    "[update] reload after commit failed; access mirroring and parent hooks skipped",
    { category: body.category, itemId: body.id, tenantId: tenantId ?? null },
  );
}

/**
 * Result when the post-commit reload failed. The write DID commit, so this is
 * not an error (a client retry would repeat a non-idempotent update): answer
 * with what is known, the item id plus the values just written.
 */
function committedItemFallback(id: string, writtenValues: Record<string, unknown>): Record<string, unknown> {
  return { ...writtenValues, _id: id };
}

async function runTriggerParentHooks({
  body,
  userContext,
  cfgForCat,
  activeTenantConfigs,
  changedFields,
  updatedDoc,
  broadcastCallback,
}: {
  body: CheckedUpdateBody;
  userContext: HookUserContext;
  cfgForCat: UpdateCategoryConfig | undefined;
  activeTenantConfigs: UpdateCategoryConfigs;
  changedFields: string[];
  updatedDoc: MirrorableDocument;
  broadcastCallback: HookBroadcast;
}) {
  const triggerConfig = cfgForCat?.forms?.update?.triggerParentHooks;
  if (
    !triggerConfig ||
    !changedFields.includes(triggerConfig.when.field) ||
    !updatedDoc
  )
    return;

  const fieldValue = updatedDoc[triggerConfig.when.field];
  if (fieldValue !== triggerConfig.when.equals) return;

  const parentCategory = updatedDoc[triggerConfig.parentField];
  // Bracket access coerces the stored value to a key the same way.
  const parentConfig = activeTenantConfigs[String(parentCategory)];
  const relatedConfig = parentConfig?.forms?.update?.related?.find(
    (r) => r.name === body.category,
  );
  const hookToRun = relatedConfig?.[triggerConfig.hookName];
  if (!hookToRun?.hooks) return;

  const operationCallback = buildParentHookOperationCallback(
    activeTenantConfigs,
    idToString(userContext?.userTenant?.tenantId),
  );
  const parentHooksResult = await runConfigActions({
    config: hookToRun.hooks,
    values: updatedDoc,
    user: userContext,
    cb: operationCallback,
    getCb: buildHookRead(userContext?.userTenant),
    models: basicModels,
    broadcastCb: broadcastCallback,
  });

  if (parentHooksResult.sideEffects.length > 0) {
    await executeSideEffects(parentHooksResult.sideEffects, {
      itemData: updatedDoc,
      user: userContext,
      models: basicModels,
      broadcastCb: broadcastCallback,
    });
  }
}

function convertArraysToDotNotation(
  values: DataRecord,
  cfgForCat: UpdateCategoryConfig | undefined,
): DataRecord {
  const formDef = cfgForCat?.forms?.update;
  const arraySectionNames = new Set([
    ...(formDef?.arrayList || []).map((s) => s.name),
    ...(formDef?.fieldList || []).map((s) => s.name),
  ]);

  const result = { ...values };
  for (const key of Object.keys(result)) {
    const rows: unknown = result[key];
    if (!arraySectionNames.has(key) || !Array.isArray(rows)) continue;
    rows.forEach((item: unknown, i: number) => {
      entriesOf(item).forEach(([field, val]) => {
        if (field !== "_id") result[`${key}.${i}.${field}`] = val;
      });
    });
    delete result[key];
  }
  return result;
}

/** `Object.entries`, with its TypeError on a null/undefined row. */
function entriesOf(value: unknown): [string, unknown][] {
  if (value == null) throw new TypeError("Cannot convert undefined or null to object");
  return Object.entries(value);
}
