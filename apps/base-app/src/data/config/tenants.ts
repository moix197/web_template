import { PLAN_CONTENTS, planContentsValues } from "../../lib/soldPlanContents";
import { TENANT_TIMEZONES, TENANT_USER_TRANSITIONS, defineCategoryConfig } from "@moix197/helpers";
// Relative imports: the MCP server `require`s configs.ts without the `@/` alias.
import { languageName, SUPPORTED_LOCALES } from "../../config/languages";
import type { IndustryRegistry } from "../../industries/_core/defineIndustry";
import { industryRegistry } from "../../industries/registry";
import { industriesWithFeature, industriesWithoutFeature } from "../../industries/featureKeys";
import { publicIndustryOptions } from "../../industries/industryOptions";

// Single-sourced select options (M2): language list comes from
// config/languages.ts, timezone list from TENANT_TIMEZONES
// (@moix197/helpers). Built once at module level and reused by both the
// create and update forms.
const LOCALE_DISPLAY_NAMES: Record<string, { en: string; es: string }> = {
    en: { en: "English", es: "Inglés" },
    es: { en: "Spanish", es: "Español" },
};

const languageOptions = SUPPORTED_LOCALES.map((locale) => ({
    value: locale,
    name: LOCALE_DISPLAY_NAMES[locale] ?? { en: languageName(locale), es: languageName(locale) },
}));

const timezoneOptions = TENANT_TIMEZONES.map((tz) => ({
    value: tz,
    name: { en: tz, es: tz },
}));

/**
 * "New workspace" industry select: the enabled public registry entries, in
 * registration order. Internal and `system` entries are left out, so the
 * select enforcement on `/api/create` rejects them for everyone.
 */
export function buildIndustrySelect(registry: Pick<IndustryRegistry, "list" | "keys">) {
    const options = publicIndustryOptions(registry);
    return { options, defaultValue: options[0]?.value };
}

const industrySelect = buildIndustrySelect(industryRegistry);

const tenants = defineCategoryConfig({
    data: {
        name: "tenants",
        singularName: { en: "workspace", es: "espacio de trabajo" },
        pluralName: { en: "workspaces", es: "espacios de trabajo" },
        hideFromNav: true,
    },
    skipRoleCheckForCreate: true, // Anyone authenticated can create workspace
    requiresActiveTenant: false, // Bootstrap category — can be created with no active tenant
    // Post-commit: drop every live socket in the deleted tenant's room.
    afterDelete: [{ type: "disconnectRealtimeUser", by: "tenantId", field: "_id" }],
    /*access: { you can handle access from here if needed
        system: {
            create: [],
            read: ["owner"],
            update: ["user"],
            delete: [],
        },
        tenant: {
            create: [],
            read: ["owner"],
            update: ["user"],
            delete: [],
        },
    },*/
    itemsTable: {
        values: ["name", "industry", "status"],
        indexValueName: "",
    },
    beforeNew: [
        {
            type: "addValue",
            modifiedValues: [
                {
                    name: "slug",
                    rule: "slug",
                    valueToUse: "name",
                },
            ],
        },
        {
            // A known industry with `billing` off: the workspace is always active (no trial).
            type: "addValue",
            condition: { path: "industry", in: industriesWithoutFeature("billing") },
            staticValues: { status: "active" },
        },
    ],
    afterNew: [
        {
            type: "newItem",
            category: "userTenants",
            insertedItemValues: {
                tenantId: "_id",
            },
            userValues: {
                userId: "id",
                "display.name": "name",
                "display.email": "account",
            },
            staticValues: {
                role: "owner",
                status: "active",
            },
        },
        {
            // Platform trial subscription: only industries with `billing` (legacy/unknown keys never match).
            type: "newItem",
            category: "subscriptions",
            condition: { path: "industry", in: industriesWithFeature("billing") },
            insertedItemValues: {
                parent_id: "_id",
                billingAccountCustomerId: "_id", // Bill the TENANT (not user)
            },
            userValues: {
                "billToDisplay.name": "name",
                "billToDisplay.email": "account",
            },
            staticValues: {
                status: "active",
                parentModel: "Tenant",
                ownerType: "tenant",
                // Trial tracking in meta field (sparse data - only free plan uses this)
                meta: {
                    trial: {
                        isTrial: true,
                    },
                },
            },
            // Per request (not module load): the trial starts when the tenant is created, and the
            // system ids come from env or the first-boot bootstrap (resolved after module load).
            modifiedValues: [
                { name: "tenantId", rule: "systemTenantId" },
                { name: "planId", rule: "systemDefaultPlanId" },
                { name: "meta.trial.startDate", rule: "now" },
                { name: `${PLAN_CONTENTS}.savedAt`, rule: "now" },
                {
                    name: "meta.trial.endDate",
                    rule: "futureDate",
                    params: { days: parseInt(process.env.TRIAL_DURATION_DAYS || "30") },
                },
            ],
            fromDbValues: [
                {
                    name: "plans",
                    // Unresolved planId throws `needs "planId"` before any query (fail closed).
                    dynamicData: [{ key: "_id", value: "planId" }],
                    valuesToUse: [
                        {
                            key: "appliedEntitlements",
                            value: "entitlements",
                        },
                        {
                            key: "planName",
                            value: "name",
                        },
                        {
                            key: "appliedLimits",
                            value: "limits",
                        },
                        {
                            key: "price",
                            value: "price",
                        },
                        {
                            key: "currency",
                            value: "currency",
                        },
                        {
                            key: "interval",
                            value: "interval",
                        },
                        {
                            key: "intervalCount",
                            value: "intervalCount",
                        },
                        ...planContentsValues,
                    ],
                },
            ],
        },

        //leave not usable for now
        //we'll integrate in the future when
        //we offer api usage and things like that
        /*{
            type: "newItem",
            category: "usage",
            insertedItemValues: {
                targetId: "id",
            },
            staticValues: {
                tenantId: "68c367deb37612b8b5dbcc1f", //Replace with the actual system Tenant id
                ownerType: "system",
                targetType: "tenant",
                key:"storageMB",
                used: 0,
            },
        },*/
    ],
    forms: {
        defaultValues: {
            status: "inactive",
            isSystem: false,
        },
        create: {
            values: [
                {
                    name: "name",
                    label: { en: "Workspace name", es: "Nombre del espacio de trabajo" },
                    placeholder: {
                        en: "Enter your workspace name here",
                        es: "Ingresa el nombre de tu espacio de trabajo aquí",
                    },
                    type: "text",
                    validation: "text",
                },
                {
                    name: "industry",
                    label: { en: "Industry", es: "Industria" },
                    type: "select",
                    validation: "text",
                    defaultValue: industrySelect.defaultValue,
                    options: industrySelect.options,
                },
                {
                    name: "language",
                    label: { en: "Language", es: "Idioma" },
                    type: "select",
                    validation: "text",
                    defaultValue: "en",
                    options: languageOptions,
                },
                {
                    name: "timezone",
                    label: { en: "Timezone", es: "Zona horaria" },
                    type: "select",
                    validation: "text",
                    defaultValue: "UTC",
                    options: timezoneOptions,
                },
            ],
        },
        update: {
            //hasSepareteActivationToggle: true,
            beforeUpdate: [
                // `paused` is the billing freeze (subscription lifecycle). The
                // tenants category is exempt from assertTenantActive, so without
                // this guard a frozen tenant could unfreeze itself. Only billing
                // jobs and the audited operator action change `paused`.
                {
                    type: "validateStatusTransition",
                    triggerFields: ["status"],
                    category: "tenants",
                    field: "status",
                    allowedTransitions: TENANT_USER_TRANSITIONS,
                    errorMessage: "This workspace status change is not allowed.",
                },
            ],
            related: [
                {
                    name: "userTenants",
                    relatedValue: "tenantId",
                    allowAddNew: false,
                    passedValue: "_id",
                    showAsArrayList: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            {
                                key: "name",
                                label: { en: "Name", es: "Nombre" },
                                value: "display.name",
                            },
                            {
                                key: "email",
                                label: { en: "Email", es: "Correo" },
                                value: "display.email",
                                className: "!col-span-4",
                            },
                            {
                                key: "role",
                                label: { en: "Role", es: "Rol" },
                                value: "role",
                                className: "!col-span-1 sm:justify-center",
                            },
                            {
                                key: "status",
                                label: { en: "Status", es: "Estado" },
                                value: "status",
                                className: "!col-span-1 sm:justify-center",
                            },
                            {
                                key: "Actions",
                                label: { en: "Actions", es: "Acciones" },
                                value: "actions",
                                type: "quickMenu",
                                className: "sm:justify-center",
                            },
                        ],
                    },
                    //TODO ADD REST OF THE DATA HERE
                },
                {
                    name: "invites",
                    relatedValue: "tenantId",
                    passedValue: "_id",
                    showAsArrayList: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            {
                                key: "invited email",
                                label: { en: "Invited email", es: "Correo invitado" },
                                value: "account",
                                className: "!col-span-5",
                            },
                            {
                                key: "role",
                                label: { en: "Role", es: "Rol" },
                                value: "role",
                                className: "sm:justify-center !col-span-1",
                            },
                            {
                                key: "status",
                                label: { en: "Status", es: "Estado" },
                                value: "status",
                                className: "sm:justify-center !col-span-1",
                            },
                            {
                                key: "expires",
                                label: { en: "Expires", es: "Expira" },
                                type: "date",
                                value: "expiresAt",
                                className: "sm:justify-center !col-span-1",
                            },
                        ],
                    },
                },
                {
                    name: "subscriptions",
                    relatedValue: "parent_id",
                    passedValue: "_id",
                    relatedDataFilters: {
                        status: [
                            "payment_session_pending",
                            "pending_activation",
                            "scheduled",
                            "active",
                        ],
                    },
                    customComponent: "SelectionGrid",
                    label: { en: "Subscription Plan", es: "Plan de Suscripción" },
                    componentProps: {
                        // Data fetching configuration
                        optionsCategory: "system.plans",
                        currentItemField: "planId",
                        extraDataCategory: "system.merchantAccounts",
                        //extraDataFilters: { status: "connected" },
                        // Payload field mapping
                        itemIdField: "newPlanId",
                        extraIdField: "merchantAccountId",
                        // Display configuration
                        displayConfig: {
                            titleField: "name",
                            subtitleField: "description",
                            priceField: "price",
                            currencyField: "currency",
                            featuresField: "entitlements",
                        },
                        // Action configuration
                        actionConfig: {
                            endpoint: "/api/payments/subscription",
                            actionLabel: { en: "Upgrade to this plan", es: "Actualizar a este plan" },
                            currentLabel: { en: "Current Plan", es: "Plan Actual" },
                            requiresExtraSelection: {
                                label: { en: "Choose payment method", es: "Elige un método de pago" },
                                displayField: "provider",
                            },
                            usePayPalButton: true,
                            paypalButtonMode: "subscription",
                        },
                        gridCols: 3,
                    },
                },
                {
                    name: "merchantAccounts",
                    showAsArrayList: true,
                    useDrawerToUpdate: true,
                    relatedValue: "tenantId",
                    passedValue: "_id",
                    itemsTable: {
                        values: [
                            {
                                key: "provider",
                                label: { en: "Provider", es: "Proveedor" },
                                value: "provider",
                                className: "sm:justify-center",
                            },
                            {
                                key: "mode",
                                label: { en: "Mode", es: "Modo" },
                                value: "mode",
                                className: "sm:justify-center",
                            },
                            {
                                key: "status",
                                label: { en: "Status", es: "Estado" },
                                value: "status",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Actions",
                                label: { en: "Actions", es: "Acciones" },
                                value: "actions",
                                type: "quickMenu",
                                className: "sm:justify-center",
                            },
                        ],
                    },
                },
            ],
            // `industry` is deliberately absent: it is locked after creation
            // (Tenant model `immutable: true` backs this up), so nobody can
            // move a workspace into a billing-off industry to escape payment.
            values: [
                {
                    // A string enum (active|inactive|paused): a boolean toggle
                    // can't be stored here, so this is a guarded select.
                    name: "status",
                    label: { en: "Status", es: "Estado" },
                    type: "select",
                    validation: "text",
                    allowedTransitions: TENANT_USER_TRANSITIONS,
                    options: [
                        { value: "active", name: { en: "Active", es: "Activo" } },
                        { value: "inactive", name: { en: "Inactive", es: "Inactivo" } },
                        { value: "paused", name: { en: "Paused (billing)", es: "Pausado (facturación)" } },
                    ],
                },
                {
                    // NOTE: no defaultValue on the update form — legacy tenants
                    // that never chose a language must stay unset so the
                    // resolver fallback applies (not silently backfilled on
                    // unrelated settings saves).
                    name: "language",
                    label: { en: "Language", es: "Idioma" },
                    type: "select",
                    validation: "text",
                    options: languageOptions,
                },
                {
                    // NOTE: no defaultValue on the update form — see above.
                    name: "timezone",
                    label: { en: "Timezone", es: "Zona horaria" },
                    type: "select",
                    validation: "text",
                    options: timezoneOptions,
                },
                /*{
					name: "plan",
					label: "Active Plan",
					type: "select",
					validation: "text",
					options: [
						{ value: "starter", name: "Starter" },
						{ value: "Premium", name: "Premium" },
					],
				},*/
            ],
        },
    },
});

export default tenants;
