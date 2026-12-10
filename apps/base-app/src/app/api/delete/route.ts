import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { assertWorkspaceWritable } from "@/lib/workspaceWritable";
import { requireRouteUserTenant } from "@/lib/routeContext";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import {
    checkIfItemExistsOnDb,
    addItemsWithTransaction,
    connectToDatabase,
    type TransactionInputOperation,
} from "@moix197/db/server";
import { getConfigByCategory } from "@/data/config/configs";
import { broadcastRealtimeEvent, isObjectIdString, readProperty, type DataRecord } from "@moix197/helpers";
import type { AuthenticatedUserTenant, CategoryAccessConfig, VerifiedSessionUser } from "@moix197/auth/src/types";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { requireDeletePermission } from "@moix197/web_auth/src/server/guard";
import {
    resolveTenantId,
    broadcastItemEvent,
    buildReadableItemFilter,
    buildCascadeDeleteFilter,
    getMembershipTenantId,
    type ScopedItemFilter,
    runBeforeDeleteHooks,
    runAfterDeleteHooks,
    buildTenantPinnedRead,
    type AfterDeleteHooksConfig,
    type BeforeDeleteHooksConfig,
} from "@moix197/server-helpers";
import type { HookBroadcast } from "@moix197/server-helpers/src/hookEngineTypes";
import { callOptionalToString } from "@moix197/server-helpers/src/untypedAccess";
import { trackDuration } from "@moix197/observability/server";

// Same exemptions as /api/update: membership and tenant rows stay manageable while paused.
const SKIPPED_CATEGORIES = ["tenants", "users", "userTenants"];

type DeleteBody = {
    id?: string;
    _id?: string;
    itemId?: string;
    category: string;
    activeTenant?: { _id?: string };
};

/** The category config slice the delete path reads (this and hook categories). */
type DeleteCategoryConfig = CategoryAccessConfig &
    BeforeDeleteHooksConfig &
    AfterDeleteHooksConfig & {
        readonly broadcastOnUpdate?: boolean;
        readonly data?: { readonly model?: string; readonly scope?: string; readonly scopeField?: string };
    };

/** The industry's category configs, as `getConfigByCategory` returns them. */
type DeleteCategoryConfigs = Readonly<Record<string, DeleteCategoryConfig | undefined>>;

/** The stored item being deleted (`scope`: parent category of scope-based items). */
type DeletableItem = DataRecord & { scope?: string; toObject?: () => DataRecord };

async function deleteDataRoute(): Promise<{ message: string }> {
    const ctx = getRequestContext();
    const body = ctx.body as DeleteBody;
    const { userToken, userTenant } = ctx;
    // A paused tenant is read-only (ended subscription or trial).
    assertWorkspaceWritable(userTenant, body.category, SKIPPED_CATEGORIES);

    // Normalize ID field - accept id, _id, or itemId
    const itemId = body.id || body._id || body.itemId;

    // Ids must be plain ObjectId strings: an object here would act as a query operator.
    if (!isObjectIdString(itemId)) {
        throw new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 });
    }

    const activeTenantConfigs: DeleteCategoryConfigs = getConfigByCategory(userTenant?.tenantId?.industry);
    const cfgForCat = activeTenantConfigs[body.category];
    const modelKey = cfgForCat?.data?.model;

    // Pin the lookup and the delete to the caller's membership tenant, data scope
    // and read visibility: an item the caller can't read looks missing.
    const itemFilter = await buildReadableItemFilter({
        category: body.category,
        id: itemId,
        cfgForCat,
        userTenant,
        userToken,
        models: basicModels,
    });

    const webhookTenantId = resolveTenantId(body.activeTenant, userTenant);
    const broadcastCallback = buildHookBroadcastCallback(activeTenantConfigs, webhookTenantId);

    const itemToDelete = await checkIfItemExistsOnDb<DeletableItem>({
        category: body.category,
        data: { ...itemFilter },
        models: basicModels,
        modelKey,
        skipNotFound: true,
    });

    if (!itemToDelete) {
        throw new UserFacingError({ key: "errors.itemNotFound", statusCode: 404 });
    }

    const member = requireRouteUserTenant(ctx);
    requireDeletePermission(cfgForCat, {
        categoryName: body.category,
        industry: member.tenantId.industry,
        tenantRoleKey: member.role,
        parentCategory: cfgForCat?.data?.scope === "related" ? itemToDelete?.scope : undefined,
    });

    await runDeleteLifecycle({
        body, userToken, userTenant, cfgForCat,
        activeTenantConfigs, itemId, itemFilter, broadcastCallback,
        itemToDelete, webhookTenantId,
    });

    return { message: `${body.category} item deleted successfully` };
}

// --- File-local helpers ---

function buildHookBroadcastCallback(
    activeTenantConfigs: DeleteCategoryConfigs,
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

async function runDeleteLifecycle({
    body,
    userToken,
    userTenant,
    cfgForCat,
    itemId,
    itemFilter,
    broadcastCallback,
    itemToDelete,
    webhookTenantId,
}: {
    body: DeleteBody;
    userToken: VerifiedSessionUser | undefined;
    userTenant: AuthenticatedUserTenant | null | undefined;
    cfgForCat: DeleteCategoryConfig | undefined;
    activeTenantConfigs: DeleteCategoryConfigs;
    itemId: string;
    itemFilter: ScopedItemFilter;
    broadcastCallback: HookBroadcast;
    itemToDelete: DeletableItem;
    webhookTenantId: string;
}) {
    const deletedItemData = {
        ...itemToDelete.toObject?.(),
        ...itemToDelete,
    };

    const dbOperations: TransactionInputOperation[] = [
        {
            type: "delete" as const,
            category: body.category,
            filter: { ...itemFilter },
            modelKey: cfgForCat?.data?.model,
            single: true,
        },
    ];

    if (cfgForCat?.afterDelete) {
        for (const hook of cfgForCat.afterDelete) {
            if (hook.type === "deleteItem") {
                const filter = buildCascadeDeleteFilter(
                    hook.filter,
                    deletedItemData,
                    getMembershipTenantId(userTenant),
                );
                if (!filter) continue;

                dbOperations.push({
                    type: "delete" as const,
                    category: hook.category,
                    filter,
                    modelKey: hook.modelKey || hook.category,
                });
            }
        }
    }

    // Create a session for atomic delete operations
    const { client } = await connectToDatabase();
    const session = client.startSession();

    try {
        session.startTransaction({
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" },
        });

        // Inside the transaction so race-sensitive guards (last active owner) see and lock it.
        await runBeforeDeleteHooks({
            cfgForCat, item: itemToDelete, userToken, userTenant,
            getCb: buildTenantPinnedRead(checkIfItemExistsOnDb, getMembershipTenantId(userTenant)),
            models: basicModels, session,
        });

        await addItemsWithTransaction({ operations: dbOperations, models: basicModels, session });

        await session.commitTransaction();
    } catch (error) {
        await session.abortTransaction();
        throw error;
    } finally {
        session.endSession();
    }

    // Side-effects execute AFTER commit
    await broadcastItemEvent({
        event: "category:itemDeleted",
        category: body.category,
        itemId,
        tenantId: webhookTenantId,
        cfgForCat,
        item: deletedItemData,
    });

    await trackDuration(
        "runConfigActions:afterDelete",
        () => runAfterDeleteHooks({
            cfgForCat,
            item: deletedItemData,
            userToken,
            userTenant,
            models: basicModels,
            broadcastCb: broadcastCallback,
        }),
        { meta: { category: body.category, hookType: "afterDelete" } },
    );
}

export const POST = apiHandler(
    { POST: deleteDataRoute },
    {
        auth: {
            action: "delete",
            systemRoles: ["owner", "user"],
            permissionsFrom: "body.category",
            tenantIdFrom: (ctx) =>
                (ctx.body as DeleteBody | null)?.activeTenant?._id,
        },
        observability: {
            category: "body.category",
            action: "delete",
        },
    },
);
