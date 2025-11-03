import { FaCamera } from "@react-icons/all-files/fa/FaCamera";
import { VisibilityConfig } from "@moix197/helpers/src/visibilitySystem";
import { AccessMirroringConfig } from "@moix197/helpers/src/accessMirroring";

//import { FaLayerGroup } from "@react-icons/all-files/fa/FaLayerGroup";

const videography_projects = {
    data: {
        name: "video",
        model: "projects",
        singularName: "Project",
        pluralName: "Projects",
        icon: FaCamera,
        //icon: FaLayerGroup,
        scope: "all",
    },

    // Enable assigned view toggle
    views: {
        enabled: true,
    },
    itemsTable: {
        values: [
            { key: "title", value: "title" },
            { key: "client", value: "clientDisplay.name" },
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
        delay: 5000, // 3-second countdown
        showToast: true,
        clearForm: true,
    },
    beforeNew: [
        {
            type: "addValue",
            staticValues: {
                industry: "wedding_videography",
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
            insertedItemValues: {
                projectId: "_id",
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
        {
            type: "newItem",
            category: "tasks",
            insertedItemValues: {
                projectId: "_id",
            },
            userValues: {
                createdBy: "userTenant._id",
                tenantId: "userTenant.tenantId",
                "createdByDisplay.email": "userTenant.display.email",
                "createdByDisplay.name": "userTenant.display.name",
            },
            staticValues: {
                kind: "edit",
                status: "todo",
                priority: "normal",
            },
            modifiedValues: [
                {
                    name: "title",
                    rule: "appendText",
                    valueToUse: "title",
                    params: { appendValue: " - edit task" },
                },
            ],
        },
        {
            type: "newItem",
            category: "weddings",
            insertedItemValues: {
                projectId: "_id",
            },
            userValues: {
                tenantId: "userTenant.tenantId",
            },
            staticValues: {
                eventDate: new Date(),
                timezone: "America/New_York",
            },
        },
        {
            type: "updateItem",
            category: "projects",
            itemId: "_id",
            staticValues: {
                dataModel: "Wedding",
            },
            insertedItemValues: {
                data: "weddingsId",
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
                { name: "stage" },
                { name: "status" },
                { name: "client" },
                { name: "seqId" },
            ],
        },
        new: [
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
                validation: "text",
                keyToUseAsValue: "_id",
                keyToDisplay: "email",
                optionsFilter: {
                    key: "roles",
                    value: "customer",
                },
                options: "contacts",
            },
            {
                name: "stage",
                label: "stage",
                type: "select",
                defaultValue: "planning",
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
                validation: "text",
                defaultValue: "normal",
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
        ],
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
                    relatedValue: "projectId",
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
                    relatedValue: "projectId",
                    passedValue: "_id",
                    showAsArrayList: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            { key: "title", value: "title" },
                            {
                                key: "kind",
                                value: "kind",
                                className: "sm:justify-center",
                            },
                            {
                                key: "status",
                                value: "status",
                                className: "sm:justify-center",
                            },
                            {
                                key: "priority",
                                value: "priority",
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
                    relatedValue: "projectId",
                    showAtMain: true,
                    showAsArrayList: true,
                    passedValue: "_id",
                    sectionTitle: "assigned Plan",
                    sectionTitleSingular: "Plan",
                    useDrawerToUpdate: true,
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
                    defaultValue: "planning",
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
                    validation: "text",
                    defaultValue: "normal",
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
                    validation: "text",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "email",
                    optionsFilter: {
                        key: "roles",
                        value: "vendor",
                    },
                    options: "contacts",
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
                },
            ],
        },
    },

    // Visibility configuration for videography projects
    visibility: {
        rules: {
            private: {
                allowedRoles: [],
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
                strategy: "indirect", // Find weddings where wedding.projectId = project._id
                matchField: "projectId", // The field in weddings to match
            },
        ],
    } as AccessMirroringConfig,
};

export default videography_projects;
