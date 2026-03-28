const tenants = {
    data: {
        name: "tenants",
        singularName: "workspace",
        pluralName: "workspaces",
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
                    label: "Workspace name",
                    placeholder: "Enter your workspace name here",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "industry",
                    label: "Industry",
                    type: "select",
                    validation: "text",
                    defaultValue: "weddings",
                    options: [
                        { value: "weddings", name: "Weddings" },
                        { value: "gyms", name: "Gyms" },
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
                                value: "display.name",
                            },
                            {
                                key: "email",
                                value: "display.email",
                                className: "!col-span-4",
                            },
                            {
                                key: "role",
                                value: "role",
                                className: "!col-span-1 sm:justify-center",
                            },
                            {
                                key: "status",
                                value: "status",
                                className: "!col-span-1 sm:justify-center",
                            },
                            {
                                key: "Actions",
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
                                value: "account",
                                className: "!col-span-5",
                            },
                            {
                                key: "role",
                                value: "role",
                                className: "sm:justify-center !col-span-1",
                            },
                            {
                                key: "status",
                                value: "status",
                                className: "sm:justify-center !col-span-1",
                            },
                            {
                                key: "expires",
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
                    label: "Subscription Plan",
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
                            endpoint: "/api/payments/upgrade-subscription",
                            actionLabel: "Upgrade to this plan",
                            currentLabel: "Current Plan",
                            requiresExtraSelection: {
                                label: "Choose payment method",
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
                                value: "provider",
                                className: "sm:justify-center",
                            },
                            {
                                key: "mode",
                                value: "mode",
                                className: "sm:justify-center",
                            },
                            {
                                key: "status",
                                value: "status",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Actions",
                                value: "actions",
                                type: "quickMenu",
                                className: "sm:justify-center",
                            },
                        ],
                    },
                },
                {
                    name: "emailIntegrations",
                    showAsArrayList: true,
                    useDrawerToUpdate: true,
                    relatedValue: "tenantId",
                    passedValue: "_id",
                    itemsTable: {
                        values: [
                            { key: "email", value: "email" },
                            {
                                key: "provider",
                                value: "provider",
                                className: "sm:justify-center",
                            },
                            {
                                key: "status",
                                value: "status",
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
