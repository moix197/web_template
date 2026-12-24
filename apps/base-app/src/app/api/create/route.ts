import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { assertWorkspaceWritable } from "@/lib/workspaceWritable";
import { requireCategoryConfig } from "@/lib/requireCategoryConfig";
import { ITEM_WRITE_JSON_MAX_BYTES } from "@/lib/boundedRequestBody";
import { isMembershipSourceDocument } from "@moix197/helpers/src/membershipOperations";
import type { IdLike } from "@moix197/helpers";
import { serverT } from "@moix197/i18n/server";
import { basicModels } from "@/data/models/models";
import { connectToDatabase } from "@moix197/db/server";
import { lockPlanParent, validateCreateValues } from "@/lib/extraParents";
import { getConfigByCategory } from "@/data/config/configs";
import { getRequestContext } from "@moix197/next-server";
import { canCreateWithoutActiveTenant } from "@moix197/helpers";
import { runAccessMirroringHook } from "@moix197/helpers/src/accessMirroringHooks";
import { redactWriteOnlyFields } from "@moix197/helpers/src/writeOnlyFields";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import {
  broadcastItemEvent,
  resolveContext,
  buildHookBroadcastCallback,
  runCreateLifecycle,
} from "@moix197/server-helpers";

interface CreateRequestBody {
  category: string;
  data: Record<string, unknown>;
  activeTenant?: { _id?: string };
}

interface CreateResponse {
  err?: boolean;
  message: string;
  value: {
    _id?: IdLike;
    [key: string]: unknown;
  };
}

const deps = {
  getConfigByCategory,
  basicModels,
  connectToDatabase,
  validateValues: validateCreateValues,
  beforeWrite: lockPlanParent,
  allowedFieldsForAction,
};

async function create(): Promise<CreateResponse> {
  const ctx = getRequestContext();
  // The auth config below only accepts a known `category`, and an ObjectId
  // workspace unless it is "tenants". `data` is unchecked here.
  const body = ctx.body as CreateRequestBody;
  const { userToken, userTenant } = ctx;
  // Option B: only this write guard skips for bootstrap categories (no active tenant yet).
  // assertWorkspaceWritable exempts only known billing-off industries from the freeze.
  const configs = getConfigByCategory(userTenant?.tenantId?.industry || null);
  if (!canCreateWithoutActiveTenant(configs[body.category])) {
    assertWorkspaceWritable(userTenant, body.category, []);
  }
  requireCategoryConfig(configs, body.category);
  const {
    activeTenantConfigs,
    cfgForCat,
    validatedValues,
    tenantId,
    webhookTenantId,
  } = await resolveContext(body, userToken, userTenant, deps);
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
    deps,
  });
  // The committed insert always carries `_id` (unreachable throw; narrows the row).
  if (!isMembershipSourceDocument(insertedItem)) {
    throw new Error("The created item has no _id.");
  }
  await runAccessMirroringHook(
    "create",
    insertedItem,
    body.category,
    cfgForCat,
    basicModels,
    undefined,
    undefined,
    activeTenantConfigs,
  ).catch((err: unknown) =>
    console.error(
      `Failed to run access mirroring hook for ${body.category}:`,
      err,
    ),
  );
  // The caller and the realtime event never get write-only values (stored credentials).
  const clientItem = redactWriteOnlyFields(insertedItem, cfgForCat);
  await broadcastItemEvent({
    event: "category:itemCreated",
    category: body.category,
    itemId: insertedItem._id?.toString() || "",
    tenantId: webhookTenantId,
    cfgForCat,
    item: clientItem,
  });
  return {
    message: serverT("success.itemCreated", { category: body.category }),
    value: clientItem,
  };
}

export const POST = apiHandler(
  { POST: create },
  {
    auth: {
      action: "create",
      systemRoles: ["owner", "user", "viewer"],
      tenantIdFrom: (ctx) => {
        const b = ctx.body as CreateRequestBody | null;
        // Creating a workspace is not an action in the active one: no membership check, no tenant.
        if (b?.category === "tenants") return undefined;
        const id: unknown = b?.activeTenant?._id ?? b?.data?.tenantId;
        return typeof id === "string" ? id : undefined;
      },
      permissionsFrom: (ctx) => {
        const b = ctx.body as CreateRequestBody | null;
        return b?.category === "tenants" ? [] : [`${b?.category}:create`];
      },
    },
    bodyParse: { maxBytes: ITEM_WRITE_JSON_MAX_BYTES },
    observability: {
      category: "body.category",
      action: "create",
    },
  },
);
