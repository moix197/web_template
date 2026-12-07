import { FaFileContract } from "@react-icons/all-files/fa/FaFileContract";
import { defineCategoryConfig } from "@moix197/helpers";

const applied_plans = defineCategoryConfig({
    data: {
        name: "applied_plans",
        singularName: { en: "Applied Plan", es: "Plan Aplicado" },
        pluralName: { en: "Applied Plans", es: "Planes Aplicados" },
        icon: FaFileContract,
        hideFromNav: true, // Managed through parent project items
        scope: "related",
    },

    itemsTable: {
        values: [
            { key: "Plan", label: { en: "Plan", es: "Plan" }, value: "planName", className: "col-span-2" },
            {
                key: "Base Price",
                label: { en: "Base Price", es: "Precio Base" },
                value: "basePrice",
                className: "justify-center",
            },
            {
                key: "Agreed Total",
                label: { en: "Agreed Total", es: "Total Acordado" },
                value: "agreedTotal",
                className: "justify-center",
            },
            {
                key: "Balance Due",
                label: { en: "Balance Due", es: "Saldo Pendiente" },
                value: "balanceDue",
                className: "justify-center",
            },
            {
                key: "Status",
                label: { en: "Status", es: "Estado" },
                value: "status",
                className: "justify-center",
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

    beforeNew: [
        {
            type: "addValue",
            userValues: {
                appliedBy: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
                "appliedByDisplay.name": "userTenant.display.name",
                "appliedByDisplay.email": "userTenant.display.email",
            },
            staticValues: {
                status: "active", // Always active on creation
                customPricing: false,
                depositReceived: false,
            },
            modifiedValues: [{ name: "appliedAt", rule: "now" }],
            fromDbValues: [
                // Validate project exists + fetch title for downstream hooks
                {
                    name: "projects",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "scopeId",
                        },
                    ],
                    skipNotFound: false,
                    valuesToUse: [
                        { key: "projectTitle", value: "title" },
                    ],
                },
                // Validate plan exists + enrich with snapshot data
                {
                    name: "plans",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "planId",
                        },
                    ],
                    valuesToUse: [
                        {
                            key: "planName",
                            value: "name",
                        },
                        {
                            key: "planDescription",
                            value: "description",
                        },
                        {
                            key: "basePrice",
                            value: "price",
                        },
                        {
                            key: "taxSnapshot",
                            value: "tax",
                        },
                        {
                            key: "discountSnapshot",
                            value: "discount",
                        },
                        {
                            key: "totalPrice",
                            value: "totalPrice",
                        },
                        {
                            key: "currency",
                            value: "currency",
                        },
                    ],
                },
            ],
        },
    ],

    afterNew: [
        // GUARD: Must remain at index 0. Checks if any plan (any status) was ever
        // applied to this project. committedReadCb won't see the just-created plan
        // (uncommitted), so this only finds previously committed plans.
        // If found → _guard_existingPlanId is set → newItemsFromArray hooks are skipped.
        // If not found → first plan ever → cascading creation proceeds.
        {
            type: "addValue",
            fromDbValues: [
                {
                    name: "applied_plans",
                    dynamicData: [{ key: "scopeId", value: "scopeId" }],
                    skipNotFound: true,
                    valuesToUse: [
                        { key: "_guard_existingPlanId", value: "_id" },
                    ],
                },
            ],
        },
        {
            type: "newItem",
            category: "relationships",
            staticValues: {
                rel: "applied_to",
                "from.kind": "applied_plans",
            },
            insertedItemValues: {
                "from.id": "_id", // Applied plan ID
                "to.id": "scopeId", // Parent ID (project, subscription, etc.)
                "to.kind": "scope", // Gets value from applied_plan.scope field
            },
            userValues: {
                tenantId: "userTenant.tenantId",
            },
        },

        // STEP 1: Create shoot_sessions from plan.includedSessions
        // Only fires for the first plan ever applied (guard condition).
        // Each shoot_session's afterNew auto-creates a linked filming task.
        // NOTE: shoot_sessions.beforeNew does NOT run — all required values are inlined here.
        //       If shoot_sessions.beforeNew is extended, update this hook in parallel.
        {
            type: "newItemsFromArray",
            condition: { path: "_guard_existingPlanId", exists: false },
            category: "shoot_sessions",
            modelKey: "shoot_sessions",
            sourceFromDb: {
                name: "plans",
                dynamicData: [{ key: "_id", value: "planId" }],
                arrayField: "includedSessions",
            },
            triggerAfterHooks: true,
            repeatByField: "count",
            staticValues: {
                scope: "projects",
                status: "pending",
            },
            insertedItemValues: {
                scopeId: "scopeId",
                tenantId: "tenantId",
                projectTitle: "projectTitle",
            },
            arrayEntryValues: {
                kind: "kind",
                label: "label",
            },
        },

        // STEP 2: Create applied_deliverables from plan.includedDeliverables
        // Only fires for the first plan ever applied (guard condition).
        // Each deliverable's afterNew auto-creates a linked edit task.
        // NOTE: applied_deliverables.beforeNew does NOT run — all required values are inlined here.
        //       If applied_deliverables.beforeNew is extended, update this hook in parallel.
        {
            type: "newItemsFromArray",
            condition: { path: "_guard_existingPlanId", exists: false },
            category: "applied_deliverables",
            modelKey: "applied_deliverables",
            sourceFromDb: {
                name: "plans",
                dynamicData: [{ key: "_id", value: "planId" }],
                arrayField: "includedDeliverables",
            },
            triggerAfterHooks: true,
            staticValues: {
                status: "draft",
                scope: "projects",
                currentVersion: 1,
            },
            insertedItemValues: {
                scopeId: "scopeId",
                tenantId: "tenantId",
                projectTitle: "projectTitle",
                appliedBy: "appliedBy",
                "appliedByDisplay.name": "appliedByDisplay.name",
                "appliedByDisplay.email": "appliedByDisplay.email",
            },
            arrayEntryValues: {
                deliverableId: "deliverableId",
                deliverableName: "name",
            },
            modifiedValues: [
                { name: "appliedAt", rule: "now" },
            ],
        },
    ],

    afterDelete: [
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "from.id": "_id", // Delete relationships where applied_plan is the "from" side
                "from.kind": "applied_plans",
            },
        },
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "to.id": "_id", // Delete relationships where applied_plan is the "to" side
                "to.kind": "applied_plans",
            },
        },
    ],

    forms: {
        read: {
            values: [
                { name: "scope" },
                { name: "scopeId" },
                { name: "planName" },
                { name: "planDescription" },
                { name: "basePrice" },
                { name: "taxSnapshot" },
                { name: "discountSnapshot" },
                { name: "currency" },
                { name: "totalPrice" },
                { name: "customPricing" },
                { name: "agreedTotal" },
                { name: "balanceDue" },
                { name: "depositAmount" },
                { name: "depositReceived" },
                { name: "status" },
                { name: "appliedByDisplay" },
                { name: "appliedAt" },
                { name: "notes" },
                { name: "projectTitle" },
            ],
        },
        create: {
            values: [
                {
                    name: "planId",
                    label: { en: "Select Plan", es: "Seleccionar Plan" },
                    allowAddNew: true,
                    type: "searchableSelect",
                    validation: "text",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "name",
                    options: "plans",
                    optionsFilter: {
                        key: "status",
                        value: "active",
                    },
                },
                {
                    name: "notes",
                    label: { en: "Notes (Optional)", es: "Notas (Opcional)" },
                    placeholder: {
                        en: "Add any notes about this plan application",
                        es: "Agrega cualquier nota sobre esta aplicación de plan",
                    },
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "basePrice",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "scope",
                    type: "hidden",
                    defaultValue: "projects",
                    validation: "text",
                },
                {
                    name: "scopeId",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "taxSnapshot",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "discountSnapshot",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "totalPrice",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "currency",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "basePrice",
                    label: { en: "Base Price", es: "Precio Base" },
                    placeholder: { en: "Enter the base price", es: "Ingresa el precio base" },
                    type: "number",
                    validation: "price",
                },
                {
                    name: "taxSnapshot",
                    label: { en: "Tax %", es: "Impuesto %" },
                    placeholder: { en: "Enter the tax percentage", es: "Ingresa el porcentaje de impuesto" },
                    type: "number",
                    validation: "number",
                },
                {
                    name: "discountSnapshot",
                    label: { en: "Discount %", es: "Descuento %" },
                    placeholder: { en: "Enter the discount percentage", es: "Ingresa el porcentaje de descuento" },
                    type: "number",
                    validation: "number",
                },
                {
                    name: "totalPrice",
                    label: { en: "Total Price (Auto-calculated)", es: "Precio Total (Auto-calculado)" },
                    type: "calculated",
                    calculation: "priceWithTaxAndDiscount",
                    calculationFields: {
                        basePrice: "basePrice",
                        tax: "taxSnapshot",
                        discount: "discountSnapshot",
                        currency: "currency",
                    },
                    validation: "price",
                },
                {
                    name: "customPricing",
                    label: { en: "Custom Pricing", es: "Precio Personalizado" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: false, name: { en: "No (Use Calculated)", es: "No (Usar Calculado)" } },
                        { value: true, name: { en: "Yes (Manual Pricing)", es: "Sí (Precio Manual)" } },
                    ],
                },
                {
                    name: "status",
                    label: { en: "Status", es: "Estado" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "active", name: { en: "Active", es: "Activo" } },
                        { value: "cancelled", name: { en: "Cancelled", es: "Cancelado" } },
                    ],
                },
                {
                    name: "notes",
                    label: { en: "Notes", es: "Notas" },
                    placeholder: {
                        en: "Add any notes about this plan",
                        es: "Agrega cualquier nota sobre este plan",
                    },
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
        },
    },
});

export default applied_plans;
