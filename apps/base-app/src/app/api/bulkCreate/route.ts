import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { connectToDatabase } from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";
import { getRequestContext } from "@moix197/next-server";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import {
  resolveContext,
  buildHookBroadcastCallback,
  runCreateLifecycle,
} from "@moix197/server-helpers";

const MAX_BULK_ITEMS = 100;

interface BulkCreateRequestBody {
  category: string;
  items: unknown[];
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

const deps = {
  getConfigByCategory,
  basicModels,
  connectToDatabase,
  validateValues: validateValuesFromDataModelAndReturnOnlyValidOnes,
  allowedFieldsForAction,
};

/**
 * Validates that `items` is an array of plain objects.
 * Throws with a descriptive message on any structural violation.
 */
function assertValidItemsArray(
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
    const item = items[i];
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

async function bulkCreate(): Promise<BulkCreateResponse> {
  const ctx = getRequestContext();
  const body = ctx.body as BulkCreateRequestBody;
  const { userToken, userTenant } = ctx;

  // Validate structural integrity of the items array before any DB work
  assertValidItemsArray(body.items);

  // Verify the category has opted into bulk creation
  const activeTenantConfigs = getConfigByCategory(
    userTenant?.tenantId?.industry || null,
  );
  const cfgForCat = activeTenantConfigs[body.category];

  if (!cfgForCat?.allowCreateInBulk) {
    throw new Error(
      `Bulk creation is not enabled for category '${body.category}'`,
    );
  }

  // Compute allowed fields once — same RBAC filtering as single-item create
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
    },
  );

  const allFormFields = cfgForCat?.forms?.["create"]?.values ?? [];
  const filteredFormFields = allFormFields.filter((f: any) =>
    allowed.has(f.name),
  );

  const results: BulkCreateResult[] = [];
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < body.items.length; i++) {
    const rawItem = body.items[i] as Record<string, unknown>;

    try {
      // Strip to validated fields — same validation contract as single-item create
      const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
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

  return { results, succeeded, failed };
}

export const POST = apiHandler(
  { POST: bulkCreate },
  {
    auth: {
      action: "create",
      systemRoles: ["owner", "user", "viewer"],
      tenantIdFrom: (ctx) => {
        const b = ctx.body as BulkCreateRequestBody | null;
        return b?.activeTenant?._id;
      },
      permissionsFrom: (ctx) => {
        const b = ctx.body as BulkCreateRequestBody | null;
        return b?.category ? [`${b.category}:create`] : [];
      },
    },
    observability: {
      category: "body.category",
      action: "create",
    },
  },
);
