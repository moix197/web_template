import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-ui";
import { basicModels } from "@/data/models/models";
import {
  updateItemFromDb,
  addItemToDb,
  addItemsWithTransaction,
  checkIfItemExistsOnDb,
} from "@moix197/db/server";
import { getConfigByCategory } from "@/data/config/configs";
import { requireUserWithRole } from "@moix197/web_auth";
import { checkUpdatePermission } from "@moix197/web_auth/src/server/membershipCheck";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { broadcastRealtimeEvent, assertTenantActive } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { runConfigActions, executeSideEffects, runFieldListHooks } from "@moix197/helpers/server";
import { runAccessMirroringHook } from "@moix197/helpers/src/accessMirroringHooks";
import {
  resolveTenantId,
  buildUserContext,
  broadcastItemEvent,
} from "@moix197/server-helpers";

interface UpdateRequestBody {
  category: string;
  id: string;
  data: Record<string, unknown>;
  activeTenant?: { _id?: string };
}

const SKIPPED_CATEGORIES = ["tenants", "users", "userTenants"];

async function updateDataRoute(req: Request): Promise<any> {
  const body = (await req.json()) as UpdateRequestBody;
  const { userToken, userTenant } = await resolveAuth(req, body);
  assertTenantActive(userTenant, body.category, SKIPPED_CATEGORIES);
  const {
    activeTenantConfigs,
    cfgForCat,
    validatedValues,
    webhookTenantId,
    currentItem,
    changedFields,
    modelKey,
  } = await resolveContext(body, userToken, userTenant);
  await assertMembershipPermission(cfgForCat, userTenant, body, currentItem);
  const broadcastCallback = buildHookBroadcastCallback(
    activeTenantConfigs,
    webhookTenantId,
  );
  const updatedDoc = await runUpdateLifecycle({
    body,
    userToken,
    userTenant,
    cfgForCat,
    activeTenantConfigs,
    validatedValues,
    changedFields,
    modelKey,
    broadcastCallback,
  });
  await broadcastItemEvent({
    event: "category:itemUpdated",
    category: body.category,
    itemId: body.id,
    tenantId: webhookTenantId,
    cfgForCat,
    item: updatedDoc,
    patch: validatedValues,
  });
  return { message: `${body.category} item UPDATED successfully` };
}

// IMPORTANT: update intentionally omits `models` from requireUserWithRole — do NOT add it
async function resolveAuth(req: Request, body: UpdateRequestBody) {
  return requireUserWithRole({
    req,
    action: "update",
    allowedSystemRoles: ["owner", "user"],
    requiredPermissions: [`${body.category}:update`],
    category: "userTenants",
    data: { tenantId: body?.activeTenant?._id },
    populate: { path: "tenantId" },
  });
}

async function resolveContext(
  body: UpdateRequestBody,
  userToken: any,
  userTenant: any,
) {
  const activeTenantConfigs = getConfigByCategory(
    userTenant?.tenantId?.industry,
  );
  const cfgForCat = activeTenantConfigs[body.category];
  const modelKey = cfgForCat?.data?.model;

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
    itemScope = currentItem?.scope;
  }

  const allowed = allowedFieldsForAction(
    cfgForCat,
    "update",
    { tenantRole: userTenant?.role, systemRole: userToken?.role },
    {
      categoryName: body.category,
      industry: userTenant?.tenantId?.industry,
      tenantRoleKey: userTenant?.role,
      parentCategory: itemScope, // for scope-based permissions
    },
  );

  const allDefs = cfgForCat?.forms?.update?.values ?? [];
  const filteredDefs = allDefs.filter((f: any) => allowed.has(f.name));

  const validated = validateValuesFromDataModelAndReturnOnlyValidOnes({
    configs: activeTenantConfigs,
    category: body.category,
    values: body.data,
    validFields: filteredDefs,
    valueType: "update",
  });

  await runFieldListHooks({
    values: validated,
    cfgForCat,
    formName: "update",
    hookName: "beforeUpdate",
    tenantId: userTenant?.tenantId?._id,
    getCb: checkIfItemExistsOnDb as any,
    models: basicModels,
  });

  const validatedValues = convertArraysToDotNotation(validated, cfgForCat);

  const changedFields = Object.keys(body.data);
  const webhookTenantId = resolveTenantId(body.activeTenant, userTenant);

  return {
    activeTenantConfigs,
    cfgForCat,
    validatedValues,
    webhookTenantId,
    currentItem,
    changedFields,
    modelKey,
  };
}

async function assertMembershipPermission(
  cfgForCat: any,
  userTenant: any,
  body: UpdateRequestBody,
  currentItem: any,
) {
  if (!cfgForCat?.requireMembershipToUpdate) return;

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
    throw new UserFacingError("You need to be assigned to this item to make updates", 403);
  }
}

function buildHookBroadcastCallback(
  activeTenantConfigs: any,
  webhookTenantId: string,
) {
  return async (args: {
    category: string;
    itemId: string;
    item: any;
    tenantId: string;
  }) => {
    const hookCategoryConfig = activeTenantConfigs[args.category];
    const scopeField = hookCategoryConfig?.data?.scopeField;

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
      await secureBroadcast({
        event: "category:itemCreated",
        category: args.category,
        itemId: args.itemId,
        tenantId: args.tenantId || webhookTenantId || "",
      });
    }
  };
}

// Handles insert/update dispatch for afterUpdate hooks
function buildUpdateOperationCallback() {
  return async (args: any) => {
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
}

// Handles insert/update dispatch for triggerParentHooks — also runs access mirroring for created items
function buildParentHookOperationCallback(activeTenantConfigs: any) {
  return async (args: any) => {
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
      ).catch((err) =>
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
  broadcastCallback,
}: {
  body: UpdateRequestBody;
  userToken: any;
  userTenant: any;
  cfgForCat: any;
  activeTenantConfigs: any;
  validatedValues: any;
  changedFields: string[];
  modelKey: string;
  broadcastCallback: any;
}): Promise<any> {
  const userContext = buildUserContext(userToken, userTenant);

  const beforeUpdateResult = await runConfigActions({
    config: cfgForCat?.forms?.update?.beforeUpdate,
    values: { ...validatedValues, _id: body.id, tenantId: userTenant?.tenantId?._id },
    changedFields,
    user: userContext,
    getCb: checkIfItemExistsOnDb as any,
    models: basicModels,
    broadcastCb: broadcastCallback,
  });
  const finalValues = beforeUpdateResult.resultValues;
  const beforeUpdateSideEffects = beforeUpdateResult.sideEffects;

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

  let updatedDoc: any = null;

  if (cfgForCat?.forms?.update?.afterUpdate) {
    updatedDoc = await checkIfItemExistsOnDb({
      category: body.category,
      data: { _id: body.id },
      models: basicModels,
      modelKey,
    });

    if (updatedDoc) {
      const operationCallback = buildUpdateOperationCallback();
      const afterUpdateResult = await runConfigActions({
        config: cfgForCat.forms.update.afterUpdate,
        values: updatedDoc,
        changedFields,
        user: userContext,
        cb: operationCallback,
        transactionCb: (operations: any) =>
          addItemsWithTransaction({ operations, models: basicModels }),
        getCb: checkIfItemExistsOnDb as any,
        models: basicModels,
        broadcastCb: broadcastCallback,
      });
      const allSideEffects = [
        ...beforeUpdateSideEffects,
        ...afterUpdateResult.sideEffects,
      ];
      if (allSideEffects.length > 0) {
        await executeSideEffects(allSideEffects, {
          itemData: updatedDoc,
          changedFields,
          user: userContext,
          models: basicModels,
          broadcastCb: broadcastCallback,
        });
      }
    }
  }

  if (!updatedDoc) {
    updatedDoc = await checkIfItemExistsOnDb({
      category: body.category,
      data: { _id: body.id },
      models: basicModels,
      modelKey,
    });
  }

  if (updatedDoc) {
    await runAccessMirroringHook(
      "update",
      updatedDoc,
      body.category,
      cfgForCat,
      basicModels,
      Object.keys(validatedValues),
      oldDoc,
      activeTenantConfigs,
    ).catch((err) =>
      console.error(
        `Failed to run access mirroring hook for ${body.category}:`,
        err,
      ),
    );
  }

  await runTriggerParentHooks({
    body,
    userContext,
    cfgForCat,
    activeTenantConfigs,
    changedFields,
    updatedDoc,
    broadcastCallback,
  }).catch((err) =>
    console.error(`Failed to run parent hooks for ${body.category}:`, err),
  );

  return updatedDoc;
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
  body: UpdateRequestBody;
  userContext: any;
  cfgForCat: any;
  activeTenantConfigs: any;
  changedFields: string[];
  updatedDoc: any;
  broadcastCallback: any;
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
  const parentConfig = activeTenantConfigs[parentCategory];
  const relatedConfig = parentConfig?.forms?.update?.related?.find(
    (r: any) => r.name === body.category,
  );
  const hookToRun = relatedConfig?.[triggerConfig.hookName];
  if (!hookToRun?.hooks) return;

  const operationCallback =
    buildParentHookOperationCallback(activeTenantConfigs);
  const parentHooksResult = await runConfigActions({
    config: hookToRun.hooks,
    values: updatedDoc,
    user: userContext,
    cb: operationCallback,
    getCb: checkIfItemExistsOnDb as any,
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
  values: Record<string, any>,
  cfgForCat: any,
): Record<string, any> {
  const formDef = cfgForCat?.forms?.update;
  const arraySectionNames = new Set([
    ...(formDef?.arrayList || []).map((s: any) => s.name),
    ...(formDef?.fieldList || []).map((s: any) => s.name),
  ]);

  const result = { ...values };
  for (const key of Object.keys(result)) {
    if (!arraySectionNames.has(key) || !Array.isArray(result[key])) continue;
    result[key].forEach((item: any, i: number) => {
      Object.entries(item).forEach(([field, val]) => {
        if (field !== "_id") result[`${key}.${i}.${field}`] = val;
      });
    });
    delete result[key];
  }
  return result;
}

export const POST = apiHandler({ POST: updateDataRoute });
