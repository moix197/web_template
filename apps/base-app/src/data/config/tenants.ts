const tenants = {
    data: {
        name: "tenants",
        singularName: { en: "workspace", es: "espacio de trabajo" },
        pluralName: { en: "workspaces", es: "espacios de trabajo" },
        hideFromNav: true,
    },
    skipRoleCheckForCreate: true, // Anyone authenticated can create workspace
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
            type: "newItem",
            category: "subscriptions",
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
                tenantId: process.env.SYSTEM_TENANT_ID, //Replace with the actual system Tenant id
                parentModel: "Tenant",
                ownerType: "tenant",
                planId: process.env.SYSTEM_DEFAULT_PLAN_ID, // Replace with actual FREE TIER plan ID
                // Trial tracking in meta field (sparse data - only free plan uses this)
                meta: {
                    trial: {
                        isTrial: true,
                        startDate: new Date(),
                        endDate: new Date(
                            Date.now() +
                                parseInt(
                                    process.env.TRIAL_DURATION_DAYS || "30",
                                ) *
                                    24 *
                                    60 *
                                    60 *
                                    1000,
                        ),
                    },
                },
            },
            fromDbValues: [
                {
                    name: "plans",
                    data: { _id: process.env.SYSTEM_DEFAULT_PLAN_ID },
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
                    defaultValue: "weddings",
                    options: [
                        { value: "weddings", name: { en: "Weddings", es: "Bodas" } },
                        { value: "gyms", name: { en: "Gyms", es: "Gimnasios" } },
                    ],
                },
                {
                    name: "language",
                    label: { en: "Language", es: "Idioma" },
                    type: "select",
                    validation: "text",
                    defaultValue: "en",
                    options: [
                        { value: "en", name: { en: "English", es: "Inglés" } },
                        { value: "es", name: { en: "Spanish", es: "Español" } },
                    ],
                },
                {
                    name: "timezone",
                    label: { en: "Timezone", es: "Zona horaria" },
                    type: "select",
                    validation: "text",
                    defaultValue: "UTC",
                    options: [
                        { value: "UTC", name: { en: "UTC", es: "UTC" } },
                        { value: "America/New_York", name: { en: "America/New_York", es: "America/New_York" } },
                        { value: "America/Chicago", name: { en: "America/Chicago", es: "America/Chicago" } },
                        { value: "America/Denver", name: { en: "America/Denver", es: "America/Denver" } },
                        { value: "America/Los_Angeles", name: { en: "America/Los_Angeles", es: "America/Los_Angeles" } },
                        { value: "America/Sao_Paulo", name: { en: "America/Sao_Paulo", es: "America/Sao_Paulo" } },
                        { value: "Europe/London", name: { en: "Europe/London", es: "Europe/London" } },
                        { value: "Europe/Madrid", name: { en: "Europe/Madrid", es: "Europe/Madrid" } },
                        { value: "Europe/Paris", name: { en: "Europe/Paris", es: "Europe/Paris" } },
                        { value: "Europe/Berlin", name: { en: "Europe/Berlin", es: "Europe/Berlin" } },
                        { value: "Asia/Tokyo", name: { en: "Asia/Tokyo", es: "Asia/Tokyo" } },
                        { value: "Asia/Shanghai", name: { en: "Asia/Shanghai", es: "Asia/Shanghai" } },
                        { value: "Asia/Kolkata", name: { en: "Asia/Kolkata", es: "Asia/Kolkata" } },
                        { value: "Australia/Sydney", name: { en: "Australia/Sydney", es: "Australia/Sydney" } },
                    ],
                },
            ],
        },
        update: {
            //hasSepareteActivationToggle: true,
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
            values: [
                {
                    name: "status",
                    statusLabels: ["active", "inactive"],
                    type: "updateToggle",
                    validation: "boolean",
                },
                {
                    name: "language",
                    label: { en: "Language", es: "Idioma" },
                    type: "select",
                    validation: "text",
                    defaultValue: "en",
                    options: [
                        { value: "en", name: { en: "English", es: "Inglés" } },
                        { value: "es", name: { en: "Spanish", es: "Español" } },
                    ],
                },
                {
                    name: "timezone",
                    label: { en: "Timezone", es: "Zona horaria" },
                    type: "select",
                    validation: "text",
                    defaultValue: "UTC",
                    options: [
                        { value: "UTC", name: { en: "UTC", es: "UTC" } },
                        { value: "America/New_York", name: { en: "America/New_York", es: "America/New_York" } },
                        { value: "America/Chicago", name: { en: "America/Chicago", es: "America/Chicago" } },
                        { value: "America/Denver", name: { en: "America/Denver", es: "America/Denver" } },
                        { value: "America/Los_Angeles", name: { en: "America/Los_Angeles", es: "America/Los_Angeles" } },
                        { value: "America/Sao_Paulo", name: { en: "America/Sao_Paulo", es: "America/Sao_Paulo" } },
                        { value: "Europe/London", name: { en: "Europe/London", es: "Europe/London" } },
                        { value: "Europe/Madrid", name: { en: "Europe/Madrid", es: "Europe/Madrid" } },
                        { value: "Europe/Paris", name: { en: "Europe/Paris", es: "Europe/Paris" } },
                        { value: "Europe/Berlin", name: { en: "Europe/Berlin", es: "Europe/Berlin" } },
                        { value: "Asia/Tokyo", name: { en: "Asia/Tokyo", es: "Asia/Tokyo" } },
                        { value: "Asia/Shanghai", name: { en: "Asia/Shanghai", es: "Asia/Shanghai" } },
                        { value: "Asia/Kolkata", name: { en: "Asia/Kolkata", es: "Asia/Kolkata" } },
                        { value: "Australia/Sydney", name: { en: "Australia/Sydney", es: "Australia/Sydney" } },
                    ],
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
};

export default tenants;
