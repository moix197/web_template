// System-owner workspace creation (`/api/admin/workspaces`): any enabled,
// non-legacy, non-system industry, `internal` ones included. Runs the same
// tenant create lifecycle as `/api/create` (beforeNew slug, afterNew owner
// membership, the billing condition), with only the industry select widened
// on a copy of the tenants config. Idempotent on retry by slug.
import { UserFacingError } from "@moix197/next-server";
import { serverT } from "@moix197/i18n/server";
import { checkIfItemExistsOnDb, connectToDatabase } from "@moix197/db/server";
import { idToString, isRecord, slugify, type DataRecord } from "@moix197/helpers";
import { isMembershipSourceDocument } from "@moix197/helpers/src/membershipOperations";
import { runAccessMirroringHook } from "@moix197/helpers/src/accessMirroringHooks";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { assertBillingOperator } from "@moix197/payments/server";
import {
    broadcastItemEvent,
    buildHookBroadcastCallback,
    resolveContext,
    runCreateLifecycle,
} from "@moix197/server-helpers";
import { basicModels } from "@/data/models/models";
import { getConfigByCategory } from "@/data/config/configs";
import { operatorIndustryOptions } from "@/industries/industryOptions";
import { requireSystemTenantId, toBillingOperator, type SystemOwnerAuth } from "@/lib/billingAdmin";
import { assertWorkspaceNameAllowed } from "@/lib/workspaceSlug";

const CATEGORY = "tenants";

type ConfigMap = ReturnType<typeof getConfigByCategory>;

export interface OperatorWorkspaceResult {
    message: string;
    value: DataRecord;
    created: boolean;
}

/** `forms.create: []` is the "no manual creation" quirk (an array also has a `values` method). */
function isEmptyFormQuirk(form: object): form is readonly [] {
    return Array.isArray(form);
}

/** The tenants config with the industry select widened to the operator options. Never mutates `configs`. */
export function withOperatorIndustrySelect(configs: ConfigMap): ConfigMap {
    const tenants = configs[CATEGORY];
    const create = tenants?.forms?.create;
    if (!tenants?.forms || !create || isEmptyFormQuirk(create) || !create.values) {
        throw new Error("The tenants config has no create form.");
    }
    const values = create.values.map((field) =>
        field.name === "industry" ? { ...field, options: operatorIndustryOptions() } : field,
    );
    return { ...configs, [CATEGORY]: { ...tenants, forms: { ...tenants.forms, create: { ...create, values } } } };
}

const lifecycleDeps = {
    getConfigByCategory: (industry: string | null | undefined) =>
        withOperatorIndustrySelect(getConfigByCategory(industry)),
    basicModels,
    connectToDatabase,
    validateValues: validateValuesFromDataModelAndReturnOnlyValidOnes,
    allowedFieldsForAction,
};

function badRequest(key: string): UserFacingError {
    return new UserFacingError({ key, statusCode: 400 });
}

/** `body.data` without `tenantId` (tenants are bootstrap items; the client never picks a tenant). */
function readWorkspaceData(body: unknown): Record<string, unknown> {
    const data = isRecord(body) ? body.data : undefined;
    if (!isRecord(data)) return {};
    return Object.fromEntries(Object.entries(data).filter(([key]) => key !== "tenantId"));
}

function assertOperatorIndustry(industry: unknown): asserts industry is string {
    const allowed = operatorIndustryOptions().some((option) => option.value === industry);
    if (!allowed) throw badRequest("errors.industryNotAllowedForWorkspace");
}

/**
 * A retry: the slug's tenant is in `industry` and the operator holds an active
 * `owner` membership in it. Any other tenant with that slug is a 409.
 */
async function findRetriedWorkspace(slug: string, industry: string, operatorUserId: string): Promise<DataRecord | null> {
    const tenant = await checkIfItemExistsOnDb<DataRecord>({
        category: CATEGORY,
        data: { slug },
        models: basicModels,
        skipNotFound: true,
    });
    if (!tenant) return null;
    const tenantId = idToString(tenant._id);
    const membership = tenantId
        ? await checkIfItemExistsOnDb<DataRecord>({
              category: "userTenants",
              data: { tenantId, userId: operatorUserId, role: "owner", status: "active" },
              models: basicModels,
              skipNotFound: true,
          })
        : null;
    if (membership && tenant.industry === industry) return tenant;
    throw new UserFacingError({ key: "errors.workspaceSlugTaken", statusCode: 409 });
}

/** The `/api/create` post-insert steps: access mirroring (best-effort) and the item broadcast. */
async function finishCreate(insertedItem: DataRecord, cfgForCat: ConfigMap[string], configs: ConfigMap): Promise<void> {
    if (!isMembershipSourceDocument(insertedItem)) {
        throw new Error("The created item has no _id.");
    }
    await runAccessMirroringHook("create", insertedItem, CATEGORY, cfgForCat, basicModels, undefined, undefined, configs).catch(
        (err: unknown) => console.error(`Failed to run access mirroring hook for ${CATEGORY}:`, err),
    );
    await broadcastItemEvent({
        event: "category:itemCreated",
        category: CATEGORY,
        itemId: idToString(insertedItem._id) ?? "",
        tenantId: "",
        cfgForCat,
        item: insertedItem,
    });
}

/**
 * Creates a workspace as the system owner (`auth` from `requireSystemOwner`).
 * 400: bad body, or an industry outside `operatorIndustryOptions()`.
 * 409: the derived slug belongs to a workspace that is not the caller's retry.
 * Every check runs before any insert.
 */
export async function createWorkspaceAsOperator({
    body,
    ...auth
}: SystemOwnerAuth & { body: unknown }): Promise<OperatorWorkspaceResult> {
    const operator = toBillingOperator(auth);
    assertBillingOperator(operator, requireSystemTenantId());
    const data = readWorkspaceData(body);
    assertOperatorIndustry(data.industry);
    const { userToken, userTenant } = auth;
    const request = { category: CATEGORY, data };
    const ctx = await resolveContext(request, userToken, userTenant, lifecycleDeps);
    // Same derivation as the tenants beforeNew `slug` rule (slugify of the validated name).
    const slug = typeof ctx.validatedValues.name === "string" ? slugify(ctx.validatedValues.name) : "";
    if (!slug) throw badRequest("errors.workspaceNameRequired");
    assertWorkspaceNameAllowed(CATEGORY, ctx.validatedValues);
    const existing = await findRetriedWorkspace(slug, data.industry, operator.userId);
    if (existing) {
        return { message: serverT("success.workspaceAlreadyCreated"), value: existing, created: false };
    }
    const insertedItem = await runCreateLifecycle({
        body: request,
        userToken,
        userTenant,
        cfgForCat: ctx.cfgForCat,
        validatedValues: ctx.validatedValues,
        tenantId: ctx.tenantId,
        broadcastCallback: buildHookBroadcastCallback(ctx.activeTenantConfigs, ctx.webhookTenantId),
        deps: lifecycleDeps,
    });
    await finishCreate(insertedItem, ctx.cfgForCat, ctx.activeTenantConfigs);
    return { message: serverT("success.itemCreated", { category: CATEGORY }), value: insertedItem, created: true };
}
