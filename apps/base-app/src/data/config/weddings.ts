import { FaRing } from "@react-icons/all-files/fa/FaRing";
import { FaTasks } from "@react-icons/all-files/fa/FaTasks";
import { VisibilityConfig } from "@moix197/helpers/src/visibilitySystem";
import { AccessMirroringConfig } from "@moix197/helpers/src/accessMirroring";

const weddings = {
    data: {
        name: "weddings",
        model: "weddings",
        singularName: "Wedding",
        pluralName: "Weddings",
        icon: FaRing,
        scope: "all",
        hideFromNav: true,
        navParent: "video_projects", // Nest under Video Projects
        navOrder: 2, // Second child under parent
    },
    preventNewItemFromCategoryPage: true,
    commandPaletteConfig: {
        // Optional: Parent Relationship
        enabled: true, // Enable/disable (default: true)
        showParent: true, // Show parent item (default: true)
        showSiblings: true, // Show sibling items (default: true)
        maxSiblings: 5, // Limit siblings (default: 5)
        parentRelationship: {
            category: "projects", // Dynamic parent category from scope field
            foreignKey: "scopeId", // Field in task that links to parent
            parentKey: "_id", // Field in parent to match (default: "_id")
        },
    },
    views: {
        enabled: true,
    },
    itemsTable: {
        values: [
            { key: "title", value: "title" },
            { key: "event date", value: "eventDate", type: "date" },
            { key: "coverage hours", value: "coverageHours" },
            { key: "segments", value: "segments.length" },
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
                scope: "projects",
            },
            userValues: {
                tenantId: "userTenant.tenantId",
            },
            fromDbValues: [
                {
                    name: "projects",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "scopeId",
                        },
                    ],
                    valuesToUse: [
                        {
                            key: "projectTitle",
                            value: "title",
                        },
                    ],
                },
            ],
        },
    ],
    afterNew: [
        {
            type: "newItem",
            category: "relationships",
            staticValues: {
                rel: "has_data",
                "from.kind": "projects",
                "to.kind": "weddings",
            },
            insertedItemValues: {
                "from.id": "scopeId", // Project ID
                "to.id": "_id", // Wedding ID
            },
            userValues: {
                tenantId: "userTenant.tenantId",
            },
        },
    ],
    forms: {
        read: {
            values: [
                { name: "scope" },
                { name: "scopeId" },
                { name: "eventDate" },
                { name: "timezone" },
                { name: "coverageHours" },
                { name: "couple" },
                { name: "contacts" },
                { name: "city" },
                { name: "timeline" },
                { name: "shotList" },
                { name: "vendors" },
                { name: "notes" },
                { name: "segments" },
                { name: "tenantId" },
                { name: "documentReferences" },
                { name: "seqId" },
            ],
        },
        create: {
            values: [
                {
                    name: "scope",
                    type: "hidden",
                    defaultValue: "projects",
                    validation: "text",
                },
                {
                    name: "scopeId",
                    label: "Project",
                    type: "searchableSelect",
                    validation: "text",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "title",
                    options: "projects",
                    required: true,
                },
                {
                    name: "eventDate",
                    label: "Event Date",
                    type: "date",
                    dateView: "full",
                    validation: "date",
                    placeholder: "Main wedding date",
                    required: true,
                },
                {
                    name: "city",
                    label: "City",
                    type: "text",
                    validation: "textAllowEmptyString",
                    placeholder: "e.g., Houston",
                },
                {
                    name: "couple.partnerA",
                    label: "First Partner",
                    type: "text",
                    validation: "textAllowEmptyString",
                    placeholder: "e.g., John Smith",
                },
                {
                    name: "couple.partnerB",
                    label: "Second Partner",
                    type: "text",
                    validation: "textAllowEmptyString",
                    placeholder: "e.g., Jane Smith",
                },
                {
                    name: "coverageHours",
                    label: "Coverage Hours",
                    type: "number",
                    validation: "price",
                    placeholder: "Total hours of coverage",
                },
                {
                    name: "notes",
                    label: "Notes",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                    placeholder: "General wedding notes and details...",
                },
            ],
        },
        update: {
            /*beforeUpdate: [
                {
                    type: "addValue",
                    triggerFields: ["projectId"],
                    fromDbValues: [
                        {
                            name: "projects",
                            dynamicData: [
                                {
                                    key: "_id",
                                    value: "projectId",
                                },
                            ],
                            valuesToUse: [
                                {
                                    key: "projectTitle",
                                    value: "title",
                                },
                            ],
                        },
                    ],
                },
            ],*/
            afterUpdate: [
                // Broadcast refetch when visibility changes
                // TODO: Optimize to use role-based websocket rooms (Option 3) to only broadcast to affected users
                //       Currently broadcasts to entire tenant room (simple but less efficient for large tenants)
                {
                    type: "broadcastRefetch",
                    category: "weddings",
                    triggerFields: ["visibility"],
                },
                {
                    type: "updateItem",
                    category: "projects",
                    triggerFields: ["eventDate"],
                    filter: { _id: "scopeId" },
                    insertedItemValues: {
                        eventDate: "eventDate",
                    },
                },
            ],
            related: [
                {
                    name: "memberships",
                    label: "Users Access",
                    showAtMainTop: true,
                    relatedValue: "scopeId",
                    passedValue: "_id",
                    showListInput: true,
                    useInlineForm: true,
                    allowAddNew: true,
                    hideWhenNestedRelated: true,
                    additionalDataValues: {
                        scope: "weddings",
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
                    label: "Wedding Files",
                    showAtMain: true,
                    customComponent: "FileListDisplay",
                    relatedValue: "parentItemId",
                    passedValue: "_id",
                    rootName: "weddings",
                    aditionalDataForFetching: {
                        parentCategory: "weddings",
                    },
                    allowUpload: true,
                    allowDelete: true,
                },
            ],
            fieldList: [
                {
                    name: "segments",
                    sectionTitle: "shooting sessionss",
                    sectionTitleSingular: "shooting session",
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            {
                                key: "Session #",
                                type: "indexValueName",
                                className: "sm:justify-center !col-span-1",
                            },
                            {
                                key: "Event date",
                                value: "startAt",
                                type: "date",
                                className: "sm:justify-center",
                            },
                            {
                                key: "kind",
                                value: "kind",
                            },
                            {
                                key: "actions",
                                value: "actions",
                                type: "quickMenu",
                                className: "!col-span-3 sm:justify-center",
                            },
                        ],
                    },
                    customActions: [
                        {
                            label: "Create Tasks",
                            title: "Create tasks for this segment",
                            popoverText: "Create session task",
                            icon: FaTasks,
                            hookType: "segmentTaskSync",
                            confirmModal: {
                                active: true,
                                titleText:
                                    "Are you sure you want to create a task using this session data?",
                                confirmText: "Yes, I'm sure",
                                closeText: "Cancel",
                            },
                        },
                    ],
                    values: [
                        {
                            name: "kind",
                            label: "kind",
                            placeHolder: "rehearsal, ceremony...",
                            type: "select",
                            validation: "text",
                            defaultValue: "prep",
                            options: [
                                { name: "preparation", value: "prep" },
                                { name: "rehearsal", value: "rehearsal" },
                                { name: "ceremony", value: "ceremony" },
                                { name: "reception", value: "reception" },
                                { name: "party", value: "party" },
                                { name: "photoshoot", value: "photoshoot" },
                                { name: "full wedding", value: "full" },
                                { name: "other", value: "other" },
                            ],
                        },
                        {
                            name: "startAt",
                            label: "start date/time",
                            type: "date",
                            includeTime: true,
                            validation: "date",
                        },
                        {
                            name: "endAt",
                            label: "end date/time",
                            type: "date",
                            includeTime: true,
                            validation: "date",
                        },
                        /*{
                            name: "hours",
                            label: "duration (in hours)",
                            placeHolder: "e.g., 10",
                            type: "text",
                            validation: "number",
                        },*/
                        {
                            name: "location.name",
                            label: "Location Name",
                            placeHolder: "e.g., Big Mountain Venue",
                            type: "text",
                            validation: "textAllowEmptyString",
                        },
                        {
                            name: "location.address",
                            label: "Location Address",
                            placeHolder: "e.g., 1255 Big road Avenue 14758",
                            type: "text",
                            validation: "textAllowEmptyString",
                        },
                        {
                            name: "location.room",
                            label: "Location Room",
                            placeHolder: "e.g., 258 B",
                            type: "text",
                            validation: "textAllowEmptyString",
                        },
                        {
                            name: "notes",
                            label: "Notes",
                            placeHolder: "Enter your notes here",
                            type: "textarea",
                            validation: "textAllowEmptyString",
                        },
                    ],
                },
            ],
            values: [
                {
                    name: "city",
                    label: "City",
                    type: "text",
                    validation: "textAllowEmptyString",
                    placeholder: "e.g., Houston",
                },
                {
                    name: "couple.partnerA",
                    label: "First Partner",
                    type: "text",
                    validation: "textAllowEmptyString",
                    placeholder: "e.g., John Smith",
                },
                {
                    name: "couple.partnerB",
                    label: "Second Partner",
                    type: "text",
                    validation: "textAllowEmptyString",
                    placeholder: "e.g., Jane Smith",
                },
                {
                    name: "coverageHours",
                    label: "Coverage Hours",
                    type: "number",
                    validation: "number",
                    placeholder: "Total hours of coverage",
                },
                {
                    name: "documentReferences.timeline",
                    label: "Timeline",
                    type: "file",
                    validation: "fileObject",
                    rootName: "weddings",
                    parentId: "_id",
                    documentFolder: "timeline",
                    tenantId: "tenantId",
                    allowedTypes: [
                        "application/pdf",
                        "image/png",
                        "image/jpeg",
                    ],
                    required: false,
                },
                {
                    name: "eventDate",
                    label: "Event Date",
                    type: "date",
                    dateView: "full",
                    validation: "date",
                    placeholder: "Main wedding date",
                },
                {
                    name: "notes",
                    label: "Notes",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                    placeholder: "General wedding notes and details...",
                },
            ],
        },
    },
    // Visibility configuration for wedding industry
    visibility: {
        rules: {
            private: {
                allowedRoles: ["power_admin"],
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
            client_only: {
                allowedRoles: ["owner", "admin"],
                allowCreator: true,
                allowOwner: true,
                allowAssignees: false,
                allowTenantOwner: true,
            },
            vendor_access: {
                allowedRoles: ["owner", "admin", "videographer", "editor"],
                allowCreator: true,
                allowOwner: true,
                allowAssignees: true,
                allowTenantOwner: true,
            },
            internal_only: {
                allowedRoles: ["owner", "admin"],
                allowCreator: true,
                allowOwner: false,
                allowAssignees: false,
                allowTenantOwner: true,
            },
        },
        availableOptions: [
            "private",
            "public",
            "client_only",
            "vendor_access",
            "internal_only",
        ],
        defaultVisibility: "private",
    } as VisibilityConfig,

    // Custom action hooks - can be used by any field list in this config
    customActionHooks: {
        segmentTaskSync: {
            type: "customActionNewItem",
            targetCategory: "tasks",
            appliesTo: ["segments"],
            // Configurable field mapping from segment data to task data structure
            valuesFromParentData: [],
            valuesToUseForNewItem: [
                {
                    keyForNewItem: "scope",
                    staticValue: "projects",
                },
                {
                    keyForNewItem: "scopeId",
                    keyToGetValueFrom: "scopeId",
                    useDataFromParent: true,
                },
                {
                    keyForNewItem: "dueAt",
                    keyToGetValueFrom: "startAt",
                },
                {
                    keyForNewItem: "event.startAt",
                    keyToGetValueFrom: "startAt",
                },
                {
                    keyForNewItem: "event.endAt",
                    keyToGetValueFrom: "endAt",
                },
                {
                    keyForNewItem: "event.location",
                    keyToGetValueFrom: "location",
                },
                {
                    keyForNewItem: "event.contacts",
                    keyToGetValueFrom: "contacts",
                },
                { keyForNewItem: "status", staticValue: "todo" },
                {
                    keyForNewItem: "kind",
                    staticValue: "shoot",
                },
                {
                    keyForNewItem: "priority",
                    staticValue: "normal",
                },
                {
                    keyForNewItem: "estimateMin",
                    staticValue: "480",
                },
                {
                    keyForNewItem: "meta.segmentId",
                    keyToGetValueFrom: "_id",
                },
                {
                    keyForNewItem: "title",
                    dynamicVariablesValue:
                        "{couple.partnerA} and {couple.partnerB} filming {kind} session",
                },
                {
                    keyForNewItem: "description",
                    dynamicVariablesValue:
                        "{couple.partnerA} and {couple.partnerB} filming {kind} session. \nAddress: {location.address} \n{notes}",
                },
            ],

            // Legacy field - keeping for backward compatibility
            //syncFields: ["startAt", "endAt", "location", "contacts"],
        },
    },

    // Access mirroring configuration - mirrors wedding memberships to parent projects
    accessMirroring: {
        enabled: true,
        targets: [
            {
                category: "projects", // Mirror wedding access to projects
                relationField: "scopeId", // wedding.scopeId → projects._id
                strategy: "direct",
            },
        ],
    } as AccessMirroringConfig,
};

export default weddings;
