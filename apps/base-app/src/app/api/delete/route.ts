import { abortTransaction } from "@moix197/db/utils/abortTransaction";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { assertWorkspaceWritable } from "@/lib/workspaceWritable";
import { requireCategoryConfig } from "@/lib/requireCategoryConfig";
import { activeTenantIdFromBody, requireRouteUserTenant } from "@/lib/routeContext";
import { UserFacingError, getRequestContext, type RequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import {
    checkIfItemExistsOnDb,
    addItemsWithTransaction,
    connectToDatabase,
    type ClientSession,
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
import { retryOnWriteConflict } from "@moix197/server-helpers/src/writeConflict";
import { trackDuration } from "@moix197/observability/server";
import { parseRequestBody } from "@/lib/parseRequestBody";
import { assertDeletable } from "@/lib/keptRecords";
import { z } from "zod";

// Same exemptions as /api/update: membership and tenant rows stay manageable while paused.
const SKIPPED_CATEGORIES = ["tenants", "users", "userTenants"];

// category mirrors the auth middleware's requireCategory (`permissionsFrom: "body.category"`
// already answers 400 errors.invalidCategory first). The ids never fail the parse: they are
// coalesced (id || _id || itemId) and checked in the handler, after assertWorkspaceWritable.
// activeTenant only feeds the broadcast tenant; any other shape falls back to the membership tenant.
const deleteBody = z
    .object({
        category: z.string().refine((value) => value.trim() !== ""),
        id: z.unknown().optional(),
        _id: z.unknown().optional(),
        itemId: z.unknown().optional(),
        activeTenant: z
            .object({ _id: z.string().optional().catch(undefined) })
            .optional()
            .catch(undefined),
    })
    .transform(({ category, id, _id, itemId, activeTenant }) => ({
        category,
        itemId: id || _id || itemId,
        activeTenant,
    }));

/** The category config slice the delete path reads (this and hook categories). */
type DeleteCategoryConfig = CategoryAccessConfig &
    BeforeDeleteHooksConfig &
    AfterDeleteHooksConfig & {
        readonly broadcastOnUpdate?: boolean;
        readonly preventDelete?: boolean;
        readonly data?: { readonly model?: string; readonly scope?: string; readonly scopeField?: string };
    };

/** The industry's category configs, as `getConfigByCategory` returns them. */
type DeleteCategoryConfigs = Readonly<Record<string, DeleteCategoryConfig | undefined>>;

/** The stored item being deleted (`scope`: parent category of scope-based items). */
type DeletableItem = DataRecord & { scope?: string; toObject?: () => DataRecord };

async function deleteDataRoute(): Promise<{ message: string }> {
    const ctx = getRequestContext();
    const { category, itemId, activeTenant } = parseRequestBody(
        deleteBody,
        ctx.body,
        () => ({ key: "errors.invalidCategory", statusCode: 400 }),
    );
    const { userToken, userTenant } = ctx;
    // A paused tenant is read-only (ended subscription or trial).
    assertWorkspaceWritable(userTenant, category, SKIPPED_CATEGORIES);

    // Ids must be plain ObjectId strings: an object here would act as a query operator.
    if (!isObjectIdString(itemId)) {
        throw new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 });
    }

    const activeTenantConfigs: DeleteCategoryConfigs = getConfigByCategory(userTenant?.tenantId?.industry);
    const cfgForCat = requireCategoryConfig(activeTenantConfigs, category);
    // Records to keep (invoices): wins over every permission, "*" included.
    if (cfgForCat.preventDelete) {
        throw new UserFacingError({ key: "errors.deleteNotAllowed", statusCode: 403 });
    }
    const modelKey = cfgForCat.data?.model;
    assertDeletable(category, modelKey);

    // Pin the lookup and the delete to the caller's membership tenant, data scope
    // and read visibility: an item the caller can't read looks missing.
    const itemFilter = await buildReadableItemFilter({
        category,
        id: itemId,
        cfgForCat,
        userTenant,
        userToken,
        models: basicModels,
    });

    // Meets another write of the same record: looked up and checked again.
    const announce = await retryOnWriteConflict(() =>
        findAndDelete({ ctx, category, itemId, itemFilter, cfgForCat, activeTenantConfigs, webhookTenantId: resolveTenantId(activeTenant, userTenant) }),
    );
    await announce();

    return { message: `${category} item deleted successfully` };
}

// --- File-local helpers ---

/** Deletes in one transaction; returns what is left to do after its commit, once. */
async function findAndDelete({
    ctx,
    category,
    itemId,
    itemFilter,
    cfgForCat,
    activeTenantConfigs,
    webhookTenantId,
}: {
    ctx: RequestContext;
    category: string;
    itemId: string;
    itemFilter: ScopedItemFilter;
    cfgForCat: DeleteCategoryConfig;
    activeTenantConfigs: DeleteCategoryConfigs;
    webhookTenantId: string;
}): Promise<() => Promise<void>> {
    const { userToken, userTenant } = ctx;
    /** In the transaction, so that a record somebody deleted meanwhile is not "deleted" again. */
    const findDeletable = async (session: ClientSession): Promise<DeletableItem> => {
        const itemToDelete = await checkIfItemExistsOnDb<DeletableItem>({
            category,
            data: { ...itemFilter },
            models: basicModels,
            modelKey: cfgForCat.data?.model,
            session,
            skipNotFound: true,
        });
        if (!itemToDelete) {
            throw new UserFacingError({ key: "errors.itemNotFound", statusCode: 404 });
        }
        const member = requireRouteUserTenant(ctx);
        requireDeletePermission(cfgForCat, {
            categoryName: category,
            industry: member.tenantId.industry,
            tenantRoleKey: member.role,
            parentCategory: cfgForCat?.data?.scope === "related" ? itemToDelete?.scope : undefined,
        });
        return itemToDelete;
    };

    return runDeleteLifecycle({
        category, userToken, userTenant, cfgForCat,
        itemId, itemFilter,
        broadcastCallback: buildHookBroadcastCallback(activeTenantConfigs, webhookTenantId),
        findDeletable, webhookTenantId,
    });
}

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
    category,
    userToken,
    userTenant,
    cfgForCat,
    itemId,
    itemFilter,
    broadcastCallback,
    findDeletable,
    webhookTenantId,
}: {
    category: string;
    userToken: VerifiedSessionUser | undefined;
    userTenant: AuthenticatedUserTenant | null | undefined;
    cfgForCat: DeleteCategoryConfig | undefined;
    itemId: string;
    itemFilter: ScopedItemFilter;
    broadcastCallback: HookBroadcast;
    findDeletable: (session: ClientSession) => Promise<DeletableItem>;
    webhookTenantId: string;
}): Promise<() => Promise<void>> {
    // Create a session for atomic delete operations
    const { client } = await connectToDatabase();
    const session = client.startSession();
    let deletedItemData: DeletableItem;

    try {
        session.startTransaction({
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" },
        });

        const itemToDelete = await findDeletable(session);
        deletedItemData = { ...itemToDelete.toObject?.(), ...itemToDelete };

        // Inside the transaction so race-sensitive guards (last active owner) see and lock it.
        await runBeforeDeleteHooks({
            cfgForCat, item: itemToDelete, userToken, userTenant,
            getCb: buildTenantPinnedRead(checkIfItemExistsOnDb, getMembershipTenantId(userTenant)),
            models: basicModels, session,
        });

        const operations = listDeleteOperations({ category, cfgForCat, itemFilter, deletedItemData, userTenant });
        await addItemsWithTransaction({ operations, models: basicModels, session });

        await session.commitTransaction();
    } catch (error) {
        await abortTransaction(session);
        throw error;
    } finally {
        session.endSession();
    }

    // Side-effects execute AFTER commit, and outside the second tries.
    return async () => {
        await broadcastItemEvent({
            event: "category:itemDeleted",
            category,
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
            { meta: { category, hookType: "afterDelete" } },
        );
    };
}

/** The record itself, and what its `deleteItem` hooks delete with it. */
function listDeleteOperations({
    category,
    cfgForCat,
    itemFilter,
    deletedItemData,
    userTenant,
}: {
    category: string;
    cfgForCat: DeleteCategoryConfig | undefined;
    itemFilter: ScopedItemFilter;
    deletedItemData: DeletableItem;
    userTenant: AuthenticatedUserTenant | null | undefined;
}): TransactionInputOperation[] {
    const dbOperations: TransactionInputOperation[] = [
        {
            type: "delete" as const,
            category,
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
                assertDeletable(hook.category, hook.modelKey);

                dbOperations.push({
                    type: "delete" as const,
                    category: hook.category,
                    filter,
                    modelKey: hook.modelKey || hook.category,
                });
            }
        }
    }

    return dbOperations;
}

export const POST = apiHandler(
    { POST: deleteDataRoute },
    {
        auth: {
            action: "delete",
            systemRoles: ["owner", "user"],
            permissionsFrom: "body.category",
            tenantIdFrom: activeTenantIdFromBody,
        },
        observability: {
            category: "body.category",
            action: "delete",
        },
    },
);
