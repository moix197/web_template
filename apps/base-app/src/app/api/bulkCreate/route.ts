import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { assertWorkspaceWritable } from "@/lib/workspaceWritable";
import { requireCategoryConfig } from "@/lib/requireCategoryConfig";
import { ITEM_WRITE_JSON_MAX_BYTES } from "@/lib/boundedRequestBody";
import { isMembershipSourceDocument } from "@moix197/helpers/src/membershipOperations";
import { activeTenantIdFromBody, requireRouteUserTenant } from "@/lib/routeContext";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { connectToDatabase } from "@moix197/db/server";
import { lockPlanParent, validateCreateValues } from "@/lib/extraParents";
import { getConfigByCategory } from "@/data/config/configs";
import { getRequestContext } from "@moix197/next-server";
import { runAccessMirroringHook } from "@moix197/helpers/src/accessMirroringHooks";
import { redactWriteOnlyFields } from "@moix197/helpers/src/writeOnlyFields";
import { ACTIVITY_OUTCOME_STATE_KEY } from "@moix197/observability/server";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import {
  broadcastItemEvent,
  resolveContext,
  buildHookBroadcastCallback,
  runCreateLifecycle,
  assertValidItemsArray,
  readCreateFormValues,
} from "@moix197/server-helpers";

interface BulkCreateRequestBody {
  category: string;
  items?: unknown;
  activeTenant?: { _id?: string };
}

interface BulkCreateResult {
  index: number;
  success: boolean;
  id?: string;
  error?: string;
}

interface BulkCreateResponse {
  results: BulkCreateResult[];
  succeeded: number;
  failed: number;
}

const SKIPPED_CATEGORIES = ["tenants", "users", "userTenants"];

const deps = {
  getConfigByCategory,
  basicModels,
  connectToDatabase,
  validateValues: validateCreateValues,
  beforeWrite: lockPlanParent,
  allowedFieldsForAction,
};

async function bulkCreate(): Promise<BulkCreateResponse> {
  const ctx = getRequestContext();
  // `category` (non-blank string) and `activeTenant._id` were checked by the
  // auth config below; `items` is checked next.
  const body = ctx.body as BulkCreateRequestBody;
  const { items } = body;
  const { userTenant, userToken } = ctx;

  // Validate structural integrity of the items array before any DB work
  assertValidItemsArray(items);

  // Guard against deactivated tenants — same check as single-item create
  assertWorkspaceWritable(userTenant, body.category, SKIPPED_CATEGORIES);

  // Verify the category has opted into bulk creation
  const activeTenantConfigs = getConfigByCategory(
    userTenant?.tenantId?.industry || null,
  );
  const cfgForCat = requireCategoryConfig(activeTenantConfigs, body.category);

  if (!cfgForCat.allowCreateInBulk) {
    throw new UserFacingError({ key: "errors.bulkCreateNotEnabled", args: { category: body.category }, statusCode: 400 });
  }

  // Compute allowed fields once — same RBAC filtering as single-item create.
  // A bulk-enabled category means `<category>:create` was required, so the
  // membership is resolved.
  const member = requireRouteUserTenant(ctx);
  const allowed = allowedFieldsForAction(
    cfgForCat,
    "create",
    {
      tenantRole: member.role,
      systemRole: userToken?.role,
    },
    {
      categoryName: body.category,
      industry: member.tenantId.industry,
      tenantRoleKey: member.role,
    },
  );

  // Same create-form read as /api/create: `forms.create: []` is rejected cleanly.
  const allFormFields = readCreateFormValues(cfgForCat, body.category);
  const filteredFormFields = allFormFields.filter((f) =>
    allowed.has(f.name),
  );

  const results: BulkCreateResult[] = [];
  let succeeded = 0;
  let failed = 0;

  for (const [i, rawItem] of items.entries()) {
    try {
      // Strip to validated fields — same validation contract as single-item create
      const validatedValues = validateCreateValues({
        configs: activeTenantConfigs,
        category: body.category,
        values: rawItem,
        validFields: filteredFormFields,
      });

      // Build a minimal body shape matching what resolveContext expects.
      // activeTenant forwarded so tenant resolution is consistent with
      // the single-item create route.
      const itemBody = {
        category: body.category,
        data: rawItem,
        activeTenant: body.activeTenant,
      };

      const {
        activeTenantConfigs: itemTenantConfigs,
        cfgForCat: itemCfg,
        tenantId,
        webhookTenantId,
      } = await resolveContext(itemBody, userToken, userTenant, deps);

      const broadcastCallback = buildHookBroadcastCallback(
        itemTenantConfigs,
        webhookTenantId,
      );

      const insertedItem = await runCreateLifecycle({
        body: itemBody,
        userToken,
        userTenant,
        cfgForCat: itemCfg,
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
        itemCfg,
        basicModels,
        undefined,
        undefined,
        itemTenantConfigs,
      ).catch((err: unknown) =>
        console.error(
          `Failed to run access mirroring hook for ${body.category} at index ${i}:`,
          err,
        ),
      );

      await broadcastItemEvent({
        event: "category:itemCreated",
        category: body.category,
        itemId: insertedItem._id?.toString() || "",
        tenantId: webhookTenantId,
        cfgForCat: itemCfg,
        item: redactWriteOnlyFields(insertedItem, itemCfg),
      });

      results.push({
        index: i,
        success: true,
        id: insertedItem._id?.toString(),
      });
      succeeded++;
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Unknown error";
      results.push({ index: i, success: false, error: message });
      failed++;
      // continueOnError: do not abort the batch on a per-item failure
    }
  }

  // Item failures answer 200: tell the activity record.
  if (failed > 0) {
    ctx.state.set(ACTIVITY_OUTCOME_STATE_KEY, succeeded > 0 ? "partial" : "failed");
  }
  return { results, succeeded, failed };
}

export const POST = apiHandler(
  { POST: bulkCreate },
  {
    auth: {
      action: "create",
      systemRoles: ["owner", "user", "viewer"],
      tenantIdFrom: activeTenantIdFromBody,
      permissionsFrom: "body.category",
    },
    bodyParse: { maxBytes: ITEM_WRITE_JSON_MAX_BYTES },
    observability: {
      category: "body.category",
      action: "create",
    },
  },
);
