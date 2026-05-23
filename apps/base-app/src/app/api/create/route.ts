import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import {
  addItemToDb,
  addItemsWithTransaction,
  updateItemFromDb,
  checkIfItemExistsOnDb,
  connectToDatabase,
} from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";
import { getRequestContext } from "@moix197/next-server";
import { broadcastRealtimeEvent, assertTenantActive } from "@moix197/helpers";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import {
  runConfigActions,
  executeSideEffects,
  runFieldListHooks,
} from "@moix197/helpers/server";
import { ObjectId } from "mongodb";
import { runAccessMirroringHook } from "@moix197/helpers/src/accessMirroringHooks";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import {
  resolveTenantId,
  buildUserContext,
  broadcastItemEvent,
} from "@moix197/server-helpers";
import { trackDuration } from "@moix197/observability/server";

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

const SKIPPED_CATEGORIES = ["tenants", "users", "userTenants"];

async function create(): Promise<CreateResponse> {
  const ctx = getRequestContext();
  const body = ctx.body as CreateRequestBody;
  const { userToken, userTenant } = ctx;
  console.log("body", body);
  assertTenantActive(userTenant, body.category, SKIPPED_CATEGORIES);
  const {
    activeTenantConfigs,
    cfgForCat,
    validatedValues,
    tenantId,
    webhookTenantId,
  } = await resolveContext(body, userToken, userTenant);
  const broadcastCallback = buildHookBroadcastCallback(
    activeTenantConfigs,
    webhookTenantId,
  );
  const insertedItem = await runCreateLifecycle({
    body,
    userToken,
    userTenant,
    cfgForCat,
    validatedValues,
    tenantId,
    broadcastCallback,
  });
  await runAccessMirroringHook(
    "create",
    insertedItem,
    body.category,
    cfgForCat,
    basicModels,
    undefined,
    undefined,
    activeTenantConfigs,
  ).catch((err) =>
    console.error(
      `Failed to run access mirroring hook for ${body.category}:`,
      err,
    ),
  );
  await broadcastItemEvent({
    event: "category:itemCreated",
    category: body.category,
    itemId: insertedItem._id?.toString() || "",
    tenantId: webhookTenantId,
    cfgForCat,
    item: insertedItem,
  });
  return {
    message: `New ${body.category} item created successfully`,
    value: insertedItem,
  };
}

async function resolveContext(
  body: CreateRequestBody,
  userToken: any,
  userTenant: any,
) {
  const activeTenantId = body?.activeTenant?._id ?? body?.data?.tenantId;
  const tenantIdObj: { tenantId?: string } = activeTenantId
    ? { tenantId: activeTenantId as string }
    : {};

  const activeTenantConfigs = getConfigByCategory(
    userTenant?.tenantId?.industry || null,
  );
  const cfgForCat = activeTenantConfigs[body.category];

  const tenantId =
    body.category !== "tenants" && body.category !== "usertenants"
      ? tenantIdObj
      : {};

  const parentCategory = body.data?.scope as string | undefined;
  const allowed = allowedFieldsForAction(
    cfgForCat,
    "create",
    {
      tenantRole: userTenant?.role,
      systemRole: userToken?.role,
    },
    {
      categoryName: body.category,
      industry: userTenant?.tenantId?.industry,
      tenantRoleKey: userTenant?.role,
      parentCategory,
    },
  );

  const allFormFields = cfgForCat?.forms?.["create"]?.values ?? [];
  const filteredFormFields = allFormFields.filter((f: any) =>
    allowed.has(f.name),
  );

  const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
    configs: activeTenantConfigs,
    category: body.category,
    values: body.data,
    validFields: filteredFormFields,
  });

  await runFieldListHooks({
    values: validatedValues,
    cfgForCat,
    formName: "create",
    hookName: "beforeNew",
    tenantId: tenantIdObj?.tenantId || userTenant?.tenantId?._id,
    getCb: checkIfItemExistsOnDb as any,
    models: basicModels,
  });

  const webhookTenantId = resolveTenantId(
    body.activeTenant,
    userTenant,
    tenantIdObj.tenantId,
  );

  return {
    activeTenantConfigs,
    cfgForCat,
    validatedValues,
    tenantId,
    webhookTenantId,
  };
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

function buildOperationCallback(routeSession?: any) {
  return async (args: any) => {
    const session = args.session ?? routeSession;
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
        session,
      });
    } else {
      return await addItemToDb({ ...args, session });
    }
  };
}

async function runCreateLifecycle({
  body,
  userToken,
  userTenant,
  cfgForCat,
  validatedValues,
  tenantId,
  broadcastCallback,
}: {
  body: CreateRequestBody;
  userToken: any;
  userTenant: any;
  cfgForCat: any;
  validatedValues: any;
  tenantId: any;
  broadcastCallback: any;
}) {
  const userContext = buildUserContext(userToken, userTenant);
  const getConfigByCategoryCb = (category: string, industry?: string) => {
    const configs = getConfigByCategory(
      industry || userTenant?.tenantId?.industry,
    );
    return configs[category];
  };

  // Create a single session for the entire lifecycle (atomic transaction)
  const { client } = (await connectToDatabase()) as any;
  const session = client.startSession();

  try {
    session.startTransaction({
      readConcern: { level: "snapshot" },
      writeConcern: { w: "majority" },
    });

    const beforeNewResult = await trackDuration(
      "runConfigActions:beforeNew",
      () => runConfigActions({
        config: cfgForCat?.beforeNew,
        values: { ...validatedValues, ...tenantId },
        user: userContext,
        getCb: checkIfItemExistsOnDb as any,
        models: basicModels,
        broadcastCb: broadcastCallback,
        getConfigByCategoryCb,
        // No session — beforeNew is read-only (validation + value enrichment)
      }),
      { meta: { category: body.category, hookType: "beforeNew" } },
    );
    const finalValues = beforeNewResult.resultValues;
    const beforeNewSideEffects = beforeNewResult.sideEffects;

    const modelKey = cfgForCat?.data?.model;
    const preGeneratedId = new ObjectId();
    const finalValuesWithId = { ...finalValues, _id: preGeneratedId };
    const operationCallback = buildOperationCallback(session);

    const afterNewResult = await trackDuration(
      "runConfigActions:afterNew",
      () => runConfigActions({
        config: cfgForCat?.afterNew,
        values: finalValuesWithId,
        user: userContext,
        cb: operationCallback,
        transactionCb: (operations: any, sess?: any) =>
          addItemsWithTransaction({
            operations,
            models: basicModels,
            session: sess ?? session,
          }),
        getCb: checkIfItemExistsOnDb as any,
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

    // Side-effects execute AFTER commit (broadcasts, emails, jobs)
    const allSideEffects = [...beforeNewSideEffects, ...afterNewSideEffects];
    if (allSideEffects.length > 0) {
      await executeSideEffects(allSideEffects, {
        itemData: insertedItem,
        user: userContext,
        models: basicModels,
        broadcastCb: broadcastCallback,
      });
    }

    return insertedItem;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
}

export const POST = apiHandler(
  { POST: create },
  {
    auth: {
      action: "create",
      systemRoles: ["owner", "user", "viewer"],
      tenantIdFrom: (ctx) => {
        const b = ctx.body as CreateRequestBody | null;
        return (
          b?.activeTenant?._id ??
          (b?.data?.tenantId as string | undefined)
        );
      },
      permissionsFrom: (ctx) => {
        const b = ctx.body as CreateRequestBody | null;
        return b?.category === "tenants" ? [] : [`${b?.category}:create`];
      },
    },
    observability: {
      category: "body.category",
      action: "create",
    },
  },
);
