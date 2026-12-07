import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { requireRouteUserTenant } from "@/lib/routeContext";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { connectToDatabase } from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";
import { getRequestContext } from "@moix197/next-server";
import { assertTenantActive } from "@moix197/helpers";
import { runAccessMirroringHook } from "@moix197/helpers/src/accessMirroringHooks";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import {
  broadcastItemEvent,
  resolveContext,
  buildHookBroadcastCallback,
  runCreateLifecycle,
  assertValidItemsArray,
} from "@moix197/server-helpers";

interface BulkCreateRequestBody {
  category: string;
  items: unknown[];
  activeTenant?: { _id?: string };
}

/**
 * Minimal view of the decoded auth token populated on `RequestContext` by
 * `authMiddleware`. `RequestContext.userToken` is typed `unknown` at the
 * framework boundary (no decoded-token type is exported); we narrow it to the
 * single field this route reads — `role` is the system-level role.
 */
interface AuthTokenView {
  role?: string;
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
  validateValues: validateValuesFromDataModelAndReturnOnlyValidOnes,
  allowedFieldsForAction,
};

async function bulkCreate(): Promise<BulkCreateResponse> {
  const ctx = getRequestContext();
  const body = ctx.body as BulkCreateRequestBody;
  const { userTenant } = ctx;
  const userToken = ctx.userToken as AuthTokenView | undefined;

  // Validate structural integrity of the items array before any DB work
  assertValidItemsArray(body.items);

  // Guard against deactivated tenants — same check as single-item create
  assertTenantActive(userTenant, body.category, SKIPPED_CATEGORIES);

  // Verify the category has opted into bulk creation
  const activeTenantConfigs = getConfigByCategory(
    userTenant?.tenantId?.industry || null,
  );
  const cfgForCat = activeTenantConfigs[body.category];

  if (!cfgForCat?.allowCreateInBulk) {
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

      await runAccessMirroringHook(
        "create",
        insertedItem,
        body.category,
        itemCfg,
        basicModels,
        undefined,
        undefined,
        itemTenantConfigs,
      ).catch((err) =>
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
        item: insertedItem,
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
