import { FaCamera } from "@react-icons/all-files/fa/FaCamera";
import { VisibilityConfig } from "@moix197/helpers/src/visibilitySystem";
import { AccessMirroringConfig } from "@moix197/helpers/src/accessMirroring";

//import { FaLayerGroup } from "@react-icons/all-files/fa/FaLayerGroup";

const videography_projects = {
    data: {
        name: "video_projects",
        model: "projects",
        singularName: "Project",
        pluralName: "Video Projects",
        icon: FaCamera,
        //icon: FaLayerGroup,
        scope: "all",
        menuPosition: 1, // Position in nav
    },

    // Enable assigned view toggle
    views: {
        enabled: true,
    },
    itemsTable: {
        values: [
            { key: "title", value: "title" },
            { key: "client", value: "clientDisplay.name" },
            { key: "event date", value: "eventDate", type: "date" },
            { key: "stage", value: "stage", className: "sm:justify-center" },
            { key: "status", value: "status", className: "sm:justify-center" },
            {
                key: "actions",
                value: "actions",
                type: "quickMenu",
                className: "sm:justify-center",
            },
        ],
    },
    postCreationBehavior: {
        action: "redirect",
        delay: 5000,
        showToast: true,
        clearForm: true,
    },
    filters: {
        allowFilterByMember: true,
    },
    beforeNew: [
        {
            type: "addValue",
            staticValues: {
                industry: "wedding_videography",
                eventDate: new Date(),
            },
            userValues: {
                createdBy: "userTenant._id",
                "createdByDisplay.email": "userTenant.display.email",
                "createdByDisplay.name": "userTenant.display.name",
                owner: "userTenant._id",
                "ownerDisplay.email": "userTenant.display.email",
                "ownerDisplay.name": "userTenant.display.name",
            },
            fromDbValues: [
                {
                    name: "contacts",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "client",
                        },
                    ],
                    valuesToUse: [
                        {
                            key: "clientDisplay.name",
                            value: "displayName",
                        },
                        {
                            key: "clientDisplay.email",
                            value: "email",
                        },
                    ],
                },
            ],
        },
    ],
    afterNew: [
        /*{
            type: "newItem",
            category: "tasks",
            staticValues: {
                scope: "projects",
            },
            insertedItemValues: {
                scopeId: "_id",
            },
            userValues: {
                createdBy: "userTenant._id",
                tenantId: "userTenant.tenantId",
                "createdByDisplay.email": "userTenant.display.email",
                "createdByDisplay.name": "userTenant.display.name",
            },
            staticValues: {
                kind: "shoot",
                status: "todo",
                priority: "normal",
            },
            modifiedValues: [
                {
                    name: "title",
                    rule: "appendText",
                    valueToUse: "title",
                    params: { appendValue: " - shoot task" },
                },
            ],
        },*/
        /*{
            type: "newItem",
            category: "tasks",
            triggerAfterHooks: true, // Enable recursive hooks - task will create relationship
            staticValues: {
                scope: "projects",
                kind: "edit",
                status: "todo",
                priority: "normal",
            },
            insertedItemValues: {
                scopeId: "_id",
            },
            userValues: {
                createdBy: "userTenant._id",
                tenantId: "userTenant.tenantId",
                "createdByDisplay.email": "userTenant.display.email",
                "createdByDisplay.name": "userTenant.display.name",
            },
            modifiedValues: [
                {
                    name: "title",
                    rule: "appendText",
                    valueToUse: "title",
                    params: { appendValue: " - edit task" },
                },
            ],
        },*/
        {
            type: "newItem",
            category: "weddings",
            triggerAfterHooks: true, // Enable recursive hooks - wedding will create relationship
            staticValues: {
                scope: "projects",
                eventDate: new Date(),
                timezone: "America/New_York",
            },
            insertedItemValues: {
                scopeId: "_id",
            },
            userValues: {
                tenantId: "userTenant.tenantId",
            },
        },
        {
            type: "updateItem",
            category: "projects",
            itemId: "_id",
            staticValues: {
                dataModel: "Wedding",
                startsAt: new Date(),
            },
            insertedItemValues: {
                dataId: "weddingsId",
            },
        },
        {
            type: "newItem",
            category: "memberships",
            triggerAfterHooks: true, // Enable recursive hooks - membership will create relationship
            staticValues: {
                scope: "projects",
                role: "owner",
                status: "active",
            },
            insertedItemValues: {
                scopeId: "_id",
            },
            userValues: {
                userTenantId: "userTenant._id",
                tenantId: "userTenant.tenantId",
                "userDisplay.email": "userTenant.display.email",
                "userDisplay.name": "userTenant.display.name",
            },
        },
    ],
    forms: {
        read: {
            values: [
                { name: "title" },
                { name: "clientDisplay" },
                { name: "documentReferences" },
                { name: "tenantId" },
                { name: "eventDate" },
                { name: "data" },
                { name: "dataId" },
                { name: "stage" },
                { name: "status" },
                { name: "priority" },
                { name: "client" },
                { name: "seqId" },
            ],
        },
        create: {
            values: [
                {
                    name: "title",
                    label: "Title",
                    placeholder: "Enter your title here",
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "client",
                    label: "customer",
                    type: "searchableSelect",
                    validation: "textAllowEmptyString",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "email",
                    optionsFilter: {
                        key: "roles",
                        value: "customer",
                    },
                    options: "contacts",
                    allowAddNew: true,
                },
                {
                    name: "stage",
                    label: "stage",
                    type: "select",
                    defaultValue: "booked",
                    validation: "text",
                    options: [
                        { value: "lead", name: "lead" },
                        { value: "booked", name: "booked" },
                        { value: "planing", name: "planing" },
                        { value: "production", name: "production" },
                        { value: "revision", name: "revision" },
                        { value: "delivered", name: "delivered" },
                        { value: "archived", name: "archived" },
                    ],
                },
                {
                    name: "status",
                    label: "status",
                    type: "select",
                    defaultValue: "active",
                    validation: "text",
                    options: [
                        { value: "active", name: "active" },
                        { value: "on_hold", name: "on hold" },
                        { value: "cancelled", name: "cancelled" },
                        { value: "completed", name: "completed" },
                    ],
                },
                {
                    name: "priority",
                    label: "priority",
                    type: "select",
                    validation: "text",
                    defaultValue: "normal",
                    options: [
                        { value: "low", name: "low" },
                        { value: "normal", name: "normal" },
                        { value: "high", name: "high" },
                        { value: "urgent", name: "urgent" },
                    ],
                },
            ],
        },
        update: {
            beforeUpdate: [
                {
                    type: "addValue",
                    triggerFields: ["client"],
                    fromDbValues: [
                        {
                            name: "contacts",
                            dynamicData: [
                                {
                                    key: "_id",
                                    value: "client",
                                },
                            ],
                            valuesToUse: [
                                {
                                    key: "clientDisplay.name",
                                    value: "displayName",
                                },
                                {
                                    key: "clientDisplay.email",
                                    value: "email",
                                },
                            ],
                        },
                    ],
                },
            ],
            afterUpdate: [
                // Broadcast refetch when visibility changes
                // TODO: Optimize to use role-based websocket rooms (Option 3) to only broadcast to affected users
                //       Currently broadcasts to entire tenant room (simple but less efficient for large tenants)
                {
                    type: "broadcastRefetch",
                    category: "projects",
                    triggerFields: ["visibility"],
                },
            ],
            related: [
                {
                    name: "weddings",
                    sectionTitle: "Wedding",
                    relatedValue: "scopeId",
                    passedValue: "_id",
                    //showAtMain: true,
                    /*showAsArrayList: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [{ key: "city", value: "city" }],
                    },*/
                },
                {
                    name: "tasks",
                    sectionTitle: "Tasks",
                    relatedValue: "scopeId",
                    passedValue: "_id",
                    showAsArrayList: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            { key: "title", value: "title" },
                            {
                                key: "type",
                                value: "kind",
                                className: "sm:justify-center",
                            },
                            {
                                key: "subtype",
                                value: "subkind",
                                className: "sm:justify-center",
                            },
                            {
                                key: "status",
                                value: "status",
                                className: "sm:justify-center",
                            },
                            {
                                key: "dueAt",
                                value: "dueAt",
                                type: "date",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Actions",
                                value: "actions",
                                type: "quickMenu",
                                className: "!col-span-2 sm:justify-center",
                            },
                        ],
                    },
                },
                {
                    name: "applied_plans",
                    relatedValue: "scopeId",
                    useDrawerToUpdate: true,
                    showAtMain: true,
                    showAsArrayList: true,
                    passedValue: "_id",
                    sectionTitle: "assigned Plan",
                    sectionTitleSingular: "Plan",
                    itemsTable: {
                        values: [
                            { key: "Plan", value: "planName" },
                            {
                                key: "Base Price",
                                value: "basePrice",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Agreed Total",
                                value: "agreedTotal",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Balance Due",
                                value: "balanceDue",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Status",
                                value: "status",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Actions",
                                value: "actions",
                                type: "quickMenu",
                                className: "!col-span-2 sm:justify-center",
                            },
                        ],
                    },
                },
                {
                    name: "applied_addons",
                    sectionTitle: "assigned Addons",
                    sectionTitleSingular: "Addon",
                    relatedValue: "scopeId",
                    passedValue: "_id",
                    showAtMain: true,
                    showAsArrayList: true,
                    useDrawerToUpdate: true,
                    additionalDataValues: {
                        scope: "projects",
                    },
                    itemsTable: {
                        values: [
                            { key: "Addon", value: "addonName" },
                            {
                                key: "Qty",
                                value: "quantity",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Price",
                                value: "priceSnapshot",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Total",
                                value: "totalPrice",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Status",
                                value: "status",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Actions",
                                value: "actions",
                                type: "quickMenu",
                                className: "!col-span-2 sm:justify-center",
                            },
                        ],
                    },
                },
                {
                    name: "applied_expenses",
                    sectionTitle: "assigned Expenses",
                    sectionTitleSingular: "Expense",
                    relatedValue: "scopeId",
                    passedValue: "_id",
                    showAtMain: true,
                    showAsArrayList: true,
                    useDrawerToUpdate: true,
                    additionalDataValues: {
                        scope: "projects",
                    },
                    itemsTable: {
                        values: [
                            { key: "Expense", value: "expenseTitle" },
                            {
                                key: "Category",
                                value: "category",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Amount",
                                value: "amountSnapshot",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Qty",
                                value: "quantity",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Total",
                                value: "totalAmount",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Status",
                                value: "status",
                                className: "sm:justify-center",
                            },
                            {
                                key: "Actions",
                                value: "actions",
                                type: "quickMenu",
                                className: "!col-span-2 sm:justify-center",
                            },
                        ],
                    },
                },
                {
                    name: "memberships",
                    label: "Users Access",
                    showAtMainTop: true,
                    relatedValue: "scopeId",
                    passedValue: "_id",
                    showListInput: true,
                    useInlineForm: true,
                    allowAddNew: true,
                    additionalDataValues: {
                        scope: "projects",
                    },
                    itemsTable: {
                        values: [
                            {
                                key: "User",
                                value: "userDisplay.name",
                            },
                            {
                                key: "Email",
                                value: "userDisplay.email",
                            },
                            {
                                key: "role",
                                value: "role",
                            },
                        ],
                    },
                    customActions: [
                        {
                            icon: "FaUserMinus",
                            color: "red",
                            actionType: "delete",
                            confirmModal: {
                                active: true,
                                titleText: "Remove this user?",
                                bodyText:
                                    "This will remove the user access to this project, are you sure?",
                                confirmText: "Remove",
                                closeText: "Cancel",
                            },
                        },
                    ],
                },
                {
                    name: "fileSystem",
                    label: "Project Files",
                    showAtMain: true,
                    customComponent: "FileListDisplay",
                    relatedValue: "parentItemId",
                    passedValue: "_id",
                    rootName: "projects",
                    aditionalDataForFetching: {
                        parentCategory: "projects",
                    },
                    allowUpload: true,
                    allowDelete: true,
                },
                {
                    name: "comments",
                    label: "Comments",
                    showAtMain: true,
                    customComponent: "CommentList",
                    relatedValue: "scopeId",
                    passedValue: "_id",
                    componentProps: {
                        parentScope: "projects",
                    },
                },
            ],
            values: [
                {
                    name: "title",
                    label: "Title",
                    placeholder: "Enter your title here",
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "stage",
                    label: "stage",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "lead", name: "lead" },
                        { value: "booked", name: "booked" },
                        { value: "planing", name: "planing" },
                        { value: "production", name: "production" },
                        { value: "revision", name: "revision" },
                        { value: "delivered", name: "delivered" },
                        { value: "archived", name: "archived" },
                    ],
                },
                {
                    name: "priority",
                    label: "priority",
                    type: "select",
                    defaultValue: "normal",
                    validation: "text",
                    options: [
                        { value: "low", name: "low" },
                        { value: "normal", name: "normal" },
                        { value: "high", name: "high" },
                        { value: "urgent", name: "urgent" },
                    ],
                },
                {
                    name: "status",
                    label: "status",
                    type: "select",
                    defaultValue: "active",
                    validation: "text",
                    options: [
                        { value: "active", name: "active" },
                        { value: "on_hold", name: "on hold" },
                        { value: "cancelled", name: "cancelled" },
                        { value: "completed", name: "completed" },
                    ],
                },
                {
                    name: "client",
                    label: "customer",
                    type: "searchableSelect",
                    validation: "textAllowEmptyString",
                    keyToUseAsValue: "_id",
                    useDrawerToUpdate: true,
                    keyToDisplay: "email",
                    optionsFilter: {
                        key: "roles",
                        value: "customer",
                    },
                    options: "contacts",
                    allowAddNew: true,
                },
                {
                    name: "documentReferences.contract",
                    label: "Contract",
                    type: "file",
                    validation: "fileObject",
                    rootName: "projects",
                    parentId: "_id", // Will use project's _id
                    documentFolder: "contract",
                    tenantId: "tenantId", // Will use project's tenantId
                    allowedTypes: ["application/pdf"],
                    required: false,
                    enablePdfExtraction: true, // Enable PDF data extraction button
                },
            ],
        },
    },

    // Visibility configuration for videography projects
    visibility: {
        rules: {
            private: {
                allowedRoles: ["powerAdmin"],
                allowCreator: true,
                allowOwner: true,
                allowAssignees: true,
                allowTenantOwner: true,
            },
            public: {
                allowedRoles: ["*"],
                allowCreator: true,
                allowOwner: true,
                allowAssignees: true,
                allowTenantOwner: true,
            },
            production_team: {
                allowedRoles: ["owner", "admin", "videographer", "editor"],
                allowCreator: true,
                allowOwner: true,
                allowAssignees: true,
                allowTenantOwner: true,
            },
            client_review: {
                allowedRoles: ["owner", "admin"],
                allowCreator: true,
                allowOwner: true,
                allowAssignees: false,
                allowTenantOwner: true,
            },
        },
        availableOptions: [
            "private",
            "public",
            "hidden",
            "production_team",
            "client_review",
        ],
        defaultVisibility: "private",
    } as VisibilityConfig,
    accessMirroring: {
        enabled: true,
        targets: [
            {
                category: "weddings",
                strategy: "indirect", // Find weddings where wedding.scopeId = project._id
                matchField: "scopeId", // The field in weddings to match
            },
        ],
    } as AccessMirroringConfig,

    // PDF Extraction Configuration
    pdfExtraction: {
        fieldName: "documentReferences.contract",
        patterns: [
            {
                label: "Partner 1 Name",
                pattern: /Name of Partner 1\*[\s\n]*([^\n]+)/i,
                targetField: "couple.partnerA",
                relatedCategory: "weddings",
                relatedField: "couple.partnerA",
                transform: "trim",
            },
            {
                label: "Partner 2 Name",
                pattern: /Name of Partner 2\*[\s\n]*([^\n]+)/i,
                targetField: "couple.partnerB",
                relatedCategory: "weddings",
                relatedField: "couple.partnerB",
                transform: "trim",
            },
            /*{
                label: "Event Date",
                pattern:
                    /Date of wedding (List every day in cases of multiple day weddings)\*[\s\n]*([^\n]+)/i,
                targetField: "eventDate",
                relatedCategory: "weddings",
                relatedField: "eventDate",
                transform: "parseDate",
            },
            {
                label: "Location",
                pattern:
                    /Reception Location (please use name of the venue and exact address)\*[\s\n]*([^\n]+)/i,
                targetField: "venue.name",
                relatedCategory: "weddings",
                relatedField: "venue.name",
                transform: "trim",
            },
            {
                label: "Venue Address",
                pattern: /Venue Address:\s*([^\n]+)/i,
                targetField: "venue.address",
                relatedCategory: "weddings",
                relatedField: "venue.address",
                transform: "trim",
            },
            {
                label: "Total Amount",
                pattern: /Total Amount:\s*\$?([\d,]+\.?\d*)/,
                targetField: "totalPrice",
                relatedCategory: "weddings",
                relatedField: "agreedPrice",
                transform: "parseNumber",
            },*/
        ],
    },

    // Hooks that run ONLY after PDF extraction (not on regular updates)
    afterPdfExtraction: [
        {
            type: "updateItem",
            category: "projects",
            itemId: "_id",
            insertedItemValues: {
                title: "{extractedData.relatedItems.weddings.couple.partnerA} & {extractedData.relatedItems.weddings.couple.partnerB}",
            },
        },
        {
            type: "updateItem",
            category: "weddings",
            filter: { scopeId: "_id" },
            insertedItemValues: {
                "couple.partnerA":
                    "extractedData.relatedItems.weddings.couple.partnerA",
                "couple.partnerB":
                    "extractedData.relatedItems.weddings.couple.partnerB",
            },
        },
    ],
};

export default videography_projects;
