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
    },
    itemsTable: {
        values: [
            { key: "title", value: "title" },
            { key: "client", value: "clientDisplay.name" },
            { key: "stage", value: "stage", className: "sm:justify-center" },
            { key: "status", value: "status", className: "sm:justify-center" },
            {
                key: "Actions",
                value: "actions",
                type: "quickMenu",
                className: "!col-span-2 sm:justify-center",
            },
        ],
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
                {
                    name: "plans",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "plan",
                        },
                    ],
                    valuesToUse: [
                        {
                            key: "currency",
                            value: "currency",
                        },
                        {
                            key: "agreedTotal",
                            value: "price",
                        },
                        {
                            key: "balanceDue",
                            value: "price",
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
                { name: "stage" },
                { name: "status" },
                { name: "client" },
                { name: "plan" },
                { name: "assignees" },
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
                name: "plan",
                label: "Choose a plan",
                type: "searchableSelect",
                validation: "text",
                options: "plans",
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

                {
                    type: "addValue",
                    triggerFields: ["plan"],
                    fromDbValues: [
                        {
                            name: "plans",
                            dynamicData: [
                                {
                                    key: "_id",
                                    value: "plan",
                                },
                            ],
                            valuesToUse: [
                                {
                                    key: "currency",
                                    value: "currency",
                                },
                                {
                                    key: "agreedTotal",
                                    value: "price",
                                },
                                {
                                    key: "balanceDue",
                                    value: "price",
                                },
                            ],
                        },
                    ],
                },
                {
                    type: "addValue",
                    triggerFields: ["assignees"],
                    fromDbValues: [
                        {
                            name: "userTenants", // Collection to query
                            arrayField: "assignees", // ✨ Array field to enrich
                            matchKey: "subjectId", // ✨ Match on subjectId
                            valuesToUse: [
                                {
                                    key: "display.name", // ✨ Add to each assignee
                                    value: "display.name", // ✨ From UserTenant record
                                },
                                {
                                    key: "display.email",
                                    value: "display.email",
                                },
                            ],
                        },
                    ],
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
            ],
            arrayList: [
                {
                    name: "assignees",
                    sectionTitle: "Assignees",
                    sectionTitleSingular: "Assignee",
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            {
                                key: "Assignee #",
                                type: "indexValueName",
                                className: "sm:justify-center !col-span-1",
                            },
                            {
                                key: "Name",
                                value: "display.name",
                                className: "col-span-3",
                            },
                            {
                                key: "Actions",
                                value: "actions",
                                type: "quickMenu",
                                className: "sm:justify-center",
                            },
                        ],
                    },
                    values: [
                        {
                            name: "subjectId",
                            label: "Team Member",
                            type: "searchableSelect",
                            validation: "text",
                            keyToUseAsValue: "_id",
                            keyToDisplay: "display.email",
                            options: "userTenants",
                        },
                    ],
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
                    name: "plan",
                    label: "Choose a plan",
                    type: "searchableSelect",
                    validation: "text",
                    options: "plans",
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
        triggers: ["assignees"],
        targets: [
            {
                category: "weddings",
                strategy: "indirect", // Find weddings where wedding.projectId = project._id
                matchField: "projectId", // The field in weddings to match
                mirrorFields: ["assignees"],
            },
        ],
    } as AccessMirroringConfig,
};

export default videography_projects;
