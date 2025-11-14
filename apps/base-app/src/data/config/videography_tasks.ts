import { FaTasks } from "@react-icons/all-files/fa/FaTasks";
import { FaHandPaper } from "@react-icons/all-files/fa/FaHandPaper";
import { VisibilityConfig } from "@moix197/helpers/src/visibilitySystem";
import { AccessMirroringConfig } from "@moix197/helpers/src/accessMirroring";

const videography_tasks = {
    data: {
        name: "videography_tasks",
        model: "tasks",
        singularName: "Task",
        pluralName: "Tasks",
        icon: FaTasks,
        scope: "all", // Tenant-wide: all users see all tasks
    },

    // Post-creation behavior: Stay on page for batch task creation
    postCreationBehavior: {
        action: "stay",
        showToast: true,
        clearForm: true,
    },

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

    // Enable assigned view toggle
    views: {
        enabled: true,
    },

    // Require membership to update - users can see tasks via visibility rules
    // but need membership to edit any fields
    requireMembershipToUpdate: true,
    itemsTable: {
        values: [
            { key: "title", value: "title" },
            {
                key: "dueAt",
                value: "dueAt",
                type: "date",
                className: "sm:justify-center",
            },
            { key: "kind", value: "kind", className: "sm:justify-center" },
            { key: "status", value: "status", className: "sm:justify-center" },
            {
                key: "priority",
                value: "priority",
                className: "sm:justify-center",
            },
            {
                key: "Actions",
                value: "actions",
                type: "quickMenu",
                className: "!col-span-2 sm:justify-center",
            },
        ],
        customActions: [
            {
                label: "Show Interest",
                title: "Express interest in working on this task",
                popoverText: "Show interest",
                icon: FaHandPaper,
                hookType: "showInterest",
                targetCategory: "interests",
                confirmModal: {
                    active: true,
                    titleText: "Show your interest in this task?",
                    confirmText: "Yes, I'm interested",
                    closeText: "Cancel",
                },
                // Disable condition: check if user already has an interest record for this task
                // Note: No need to check userTenantId since backend filters interests by current user automatically
                disableCondition: {
                    type: "existsInCategory",
                    category: "interests",
                    matchFields: {
                        scope: "tasks",
                        scopeId: "_id", // Current task's _id
                    },
                },
                // State when button is disabled
                disabledState: {
                    popoverText: "You've already applied",
                    label: "Already Applied",
                },
            },
        ],
    },

    filters: {
        allowFilterByMember: true,
    },

    beforeNew: [
        //TODO FIX SO THIS CAN BE FIRED FROM THE RELATED CONFIG IN THE PROJECTS CONFIG DOC
        {
            type: "addValue",
            staticValues: {
                kind: "video_task",
                scope: "projects",
            },
            userValues: {
                createdBy: "userTenant._id",
                "createdByDisplay.email": "userTenant.display.email",
                "createdByDisplay.name": "userTenant.display.name",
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
            type: "sendNotification",
            recipients: {
                type: "relatedMembers",
                relationField: "scopeId",
                scope: "scope",
            },
            notification: {
                title: "New Task Created",
                message: "A new task '{title}' was added to the project",
                type: "info",
                priority: "normal",
                linkTo: {
                    category: "videography_tasks",
                    itemId: "_id",
                },
            },
        },
        /*{
            type: "sendEmail",
            recipients: {
                type: "relatedMembers",
                relationField: "scopeId",
                scope: "scope",
            },
            email: {
                subject: "New task in {projectTitle}",
                body: `
                <div style="font-family: sans-serif;">
                    <h2>New Task Created</h2>
                    <p>A new task was added to the project.</p>
                    <p><strong>{title}</strong></p>
                    <p>Assigned to: {assignedTo.name}</p>
                </div>
            `,
            },
        },*/
    ],

    forms: {
        read: {
            values: [
                { name: "title" },
                { name: "kind" },
                { name: "status" },
                { name: "priority" },
                { name: "description" },
                { name: "scope" },
                { name: "scopeId" },
                { name: "dueAt" },
                { name: "estimateMin" },
                { name: "actualMin" },
                { name: "assignees" },
                { name: "checklist" },
                { name: "attachments" },
                { name: "visibility" },
                { name: "event" },
                { name: "_id" },
                { name: "seqId" },
            ],
        },
        new: [
            {
                name: "scopeId",
                label: "Parent",
                type: "hidden",
                validation: "textAllowEmptyString",
            },
            {
                name: "title",
                label: "Task Title",
                placeholder: "e.g., Shoot wedding ceremony",
                type: "text",
                validation: "text",
            },
            {
                name: "kind",
                label: "Task Type",
                type: "select",
                validation: "text",
                defaultValue: "shoot",
                options: [
                    { value: "pre_production", name: "Pre-Production" },
                    { value: "video_task", name: "Filming" },
                    { value: "edit", name: "Video Editing" },
                    { value: "color_grade", name: "Color Grading" },
                    { value: "audio_mix", name: "Audio Mix" },
                    { value: "graphics", name: "Graphics/Animation" },
                    { value: "review", name: "Client Review" },
                    { value: "delivery", name: "Final Delivery" },
                    { value: "backup", name: "Backup/Archive" },
                ],
            },

            {
                name: "priority",
                label: "Priority",
                type: "select",
                validation: "text",
                defaultValue: "normal",
                options: [
                    { value: "low", name: "Low" },
                    { value: "normal", name: "Normal" },
                    { value: "high", name: "High" },
                    { value: "urgent", name: "Urgent" },
                ],
            },
            {
                name: "status",
                label: "Status",
                type: "select",
                defaultValue: "todo",
                validation: "text",
                options: [
                    { value: "todo", name: "To Do" },
                    { value: "in_progress", name: "In Progress" },
                    { value: "blocked", name: "Blocked" },
                    { value: "review", name: "Under Review" },
                    { value: "done", name: "Done" },
                    { value: "canceled", name: "Canceled" },
                ],
            },
            {
                name: "dueAt",
                label: "Due Date",
                type: "date",
                validation: "date",
                placeholder: "Select deadline",
            },
            {
                name: "estimateMin",
                label: "Estimated Time (minutes)",
                type: "number",
                validation: "number",
                placeholder: "e.g., 480 for 8 hours",
            },
            // Event details for shoots
            {
                name: "event.startAt",
                label: "Start Date/Time",
                type: "date",
                validation: "date",
                placeholder: "When does this task start?",
            },
            {
                name: "event.endAt",
                label: "End Date/Time",
                type: "date",
                dateView: "full",
                validation: "date",
                placeholder: "When does this task end?",
            },
            {
                name: "event.location.name",
                label: "Location Name",
                type: "text",
                validation: "textAllowEmptyString",
                placeholder: "e.g., St. Mary's Church, Bride's Home",
            },
            {
                name: "event.location.address",
                label: "Address",
                type: "text",
                validation: "textAllowEmptyString",
                placeholder: "Full address for GPS",
            },
            {
                name: "description",
                label: "Description",
                placeholder:
                    "Detailed task description, shot requirements, notes...",
                type: "textarea",
                validation: "textAllowEmptyString",
            },
            // Assignment
            /*{
                name: "assignees",
                label: "Assigned Team Members",
                type: "multiSelectSearchable",
                validation: "text",
                keyToUseAsValue: "_id",
                keyToDisplay: "displayName",
                options: "userTenants",
            },*/
            // Checklist for equipment/requirements
            /*{
                name: "checklist",
                label: "Task Checklist",
                type: "arrayList",
                validation: "text",
                placeholder: "Add checklist items (equipment, shots, requirements...)",
                arrayItemFields: [
                    {
                        name: "label",
                        label: "Checklist Item",
                        type: "text",
                        validation: "text",
                        placeholder: "e.g., Camera battery charged, Backup memory cards",
                    },
                    {
                        name: "done",
                        label: "Completed",
                        type: "toggle",
                        validation: "boolean",
                        defaultValue: false,
                    },
                ],
            },*/
        ],

        update: {
            afterUpdate: [
                /*{
                    type: "sendNotification",
                    triggerFields: ["status"],
                    condition: {
                        path: "status",
                        equals: "done",
                    },
                    recipients: {
                        type: "members",
                    },
                    notification: {
                        title: "Task Completed",
                        message: "Task '{title}' has been marked as complete",
                        type: "success",
                        priority: "normal",
                        linkTo: {
                            category: "videography_tasks",
                            itemId: "_id",
                        },
                    },
                },*/
                // Broadcast refetch when visibility changes
                // TODO: Optimize to use role-based websocket rooms (Option 3) to only broadcast to affected users
                //       Currently broadcasts to entire tenant room (simple but less efficient for large tenants)
                {
                    type: "broadcastRefetch",
                    category: "tasks",
                    triggerFields: ["visibility"],
                },
            ],

            related: [
                {
                    name: "interests",
                    label: "Task applications",
                    showAtMainTop: true,
                    relatedValue: "scopeId",
                    passedValue: "_id",
                    showListInput: true,
                    allowAddNew: false, // Only accept/decline existing interests
                    badgeIndicator: {
                        field: "status",
                        value: "pending",
                        color: "yellow",
                        label: "NEW",
                    },
                    renderGroup: {
                        id: "taskManagement",
                        label: "Task Management",
                        items: ["interests", "memberships"],
                        tabs: {
                            interests: "Applications",
                            memberships: "Team Access",
                        },
                    },
                    additionalDataValues: {
                        scope: "tasks",
                    },
                    itemsTable: {
                        values: [
                            {
                                key: "Email",
                                value: "userDisplay.email",
                            },
                            {
                                key: "Status",
                                value: "status",
                            },
                        ],
                    },
                    statusColors: {
                        pending: "yellow",
                        accepted: "green",
                        declined: "red",
                    },
                    customActions: [
                        {
                            icon: "FaTimes",
                            color: "red",
                            actionType: "updateField",
                            field: "status",
                            value: "declined",
                            showWhen: {
                                field: "status",
                                equals: "pending",
                            },
                            confirmModal: {
                                active: true,
                                titleText: "Decline this application?",
                                bodyText:
                                    "The applicant will not be granted access to this task.",
                                confirmText: "Decline",
                                closeText: "Cancel",
                            },
                        },
                        {
                            icon: "FaCheck",
                            color: "green",
                            actionType: "updateField",
                            field: "status",
                            value: "accepted",
                            showWhen: {
                                field: "status",
                                equals: "pending",
                            },
                            confirmModal: {
                                active: true,
                                titleText: "Accept this application?",
                                bodyText:
                                    "The applicant will be granted access to this task and related project/wedding data.",
                                confirmText: "Accept",
                                closeText: "Cancel",
                            },
                        },
                        {
                            icon: "FaUserMinus",
                            color: "red",
                            actionType: "delete",
                            showWhen: {
                                field: "status",
                                notEquals: "pending",
                            },
                            confirmModal: {
                                active: true,
                                titleText: "Remove this user?",
                                bodyText:
                                    "This will remove the interest record. Note: If already accepted, you may also need to remove them from memberships.",
                                confirmText: "Remove",
                                closeText: "Cancel",
                            },
                        },
                    ],
                    onAcceptance: {
                        hooks: [
                            {
                                type: "newItem",
                                category: "memberships",
                                staticValues: {
                                    role: "assignee",
                                    direct: true,
                                },
                                insertedItemValues: {
                                    scope: "scope",
                                    scopeId: "scopeId",
                                    userId: "userTenantId",
                                    tenantId: "tenantId",
                                },
                                fromDbValues: [
                                    {
                                        name: "userTenants",
                                        dynamicData: [
                                            {
                                                key: "_id",
                                                value: "userTenantId",
                                            },
                                        ],
                                        valuesToUse: [
                                            {
                                                key: "userDisplay.name",
                                                value: "display.name",
                                            },
                                            {
                                                key: "userDisplay.email",
                                                value: "display.email",
                                            },
                                        ],
                                    },
                                ],
                            },
                        ],
                        applyAccessMirroring: true,
                    },
                },
                {
                    name: "memberships",
                    label: "Users Access",
                    relatedValue: "scopeId",
                    useInlineForm: true,
                    showAtMainTop: true,
                    passedValue: "_id",
                    showListInput: true,
                    allowAddNew: true,
                    partOfGroup: "taskManagement",
                    additionalDataValues: {
                        scope: "tasks",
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
                            icon: "FaEdit",
                            color: "blue",
                            actionType: "edit",
                        },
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
                    label: "Tasks Files",
                    showAtMain: true,
                    customComponent: "FileListDisplay",
                    relatedValue: "parentItemId",
                    passedValue: "_id",
                    rootName: "tasks",
                    aditionalDataForFetching: {
                        parentCategory: "tasks",
                    },
                    allowUpload: true,
                    allowDelete: true,
                },
            ],

            values: [
                {
                    name: "title",
                    label: "Task Title",
                    placeholder: "e.g., Shoot wedding ceremony",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "visibility",
                    label: "visibility",
                    type: "select",
                    validation: "text",
                    options: [
                        {
                            value: "private",
                            name: "private",
                        },
                        {
                            value: "public",
                            name: "public",
                        },
                        {
                            value: "videographers",
                            name: "videographers",
                        },
                        {
                            value: "admin_team",
                            name: "admin team",
                        },
                    ],
                },
                {
                    name: "scope",
                    label: "Parent Type",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "projects", name: "Project" },
                        { value: "weddings", name: "Wedding" },
                        { value: "tasks", name: "Task" },
                    ],
                },
                {
                    name: "scopeId",
                    label: "Parent Item",
                    type: "searchableSelect",
                    validation: "textAllowEmptyString",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "title",
                    options: "projects",
                },
                {
                    name: "kind",
                    label: "Task Type",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "pre_production", name: "Pre-Production" },
                        { value: "video_task", name: "Filming" },
                        { value: "edit", name: "Video Editing" },
                        { value: "color_grade", name: "Color Grading" },
                        { value: "audio_mix", name: "Audio Mix" },
                        { value: "graphics", name: "Graphics/Animation" },
                        { value: "review", name: "Client Review" },
                        { value: "delivery", name: "Final Delivery" },
                        { value: "backup", name: "Backup/Archive" },
                    ],
                },

                {
                    name: "priority",
                    label: "Priority",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "low", name: "Low" },
                        { value: "normal", name: "Normal" },
                        { value: "high", name: "High" },
                        { value: "urgent", name: "Urgent" },
                    ],
                },
                {
                    name: "status",
                    label: "Status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "todo", name: "To Do" },
                        { value: "in_progress", name: "In Progress" },
                        { value: "blocked", name: "Blocked" },
                        { value: "review", name: "Under Review" },
                        { value: "done", name: "Done" },
                        { value: "canceled", name: "Canceled" },
                    ],
                },
                {
                    name: "dueAt",
                    label: "Due Date",
                    type: "date",
                    validation: "date",
                },
                {
                    name: "estimateMin",
                    label: "Estimated Time (minutes)",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "actualMin",
                    label: "Actual Time (minutes)",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "event.startAt",
                    label: "Start Date/Time",
                    type: "date",
                    dateView: "full",
                    validation: "date",
                },
                {
                    name: "event.endAt",
                    label: "End Date/Time",
                    type: "date",
                    dateView: "full",
                    validation: "date",
                },
                {
                    name: "event.location.name",
                    label: "Location Name",
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "event.location.address",
                    label: "Address",
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "deliverables",
                    label: "Deliverables",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "description",
                    label: "Description",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },

                /*{
                    name: "attachments",
                    label: "File Attachments",
                    type: "arrayList",
                    validation: "text",
                    arrayItemFields: [
                        {
                            name: "name",
                            label: "File Name",
                            type: "text",
                            validation: "text",
                        },
                        {
                            name: "url",
                            label: "File URL",
                            type: "text",
                            validation: "text",
                        },
                        {
                            name: "kind",
                            label: "File Type",
                            type: "select",
                            validation: "text",
                            options: [
                                { value: "raw", name: "Raw Footage" },
                                { value: "proxy", name: "Proxy/Preview" },
                                { value: "final", name: "Final Export" },
                                { value: "audio", name: "Audio File" },
                                { value: "graphics", name: "Graphics/Assets" },
                                {
                                    value: "reference",
                                    name: "Reference Material",
                                },
                                { value: "doc", name: "Document" },
                            ],
                        },
                    ],
                },*/
            ],
        },
    },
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
            admin_team: {
                allowedRoles: ["owner", "admin"],
                allowCreator: true,
                allowOwner: true,
                allowAssignees: false,
                allowTenantOwner: true,
            },
            videographers: {
                allowedRoles: ["owner", "admin", "videographer"],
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
            "videographers",
            "production_team",
            "admin_team",
        ],
        defaultVisibility: "private",
    } as VisibilityConfig,

    // Access mirroring configuration - mirrors task memberships to parent projects and weddings
    accessMirroring: {
        enabled: true,
        targets: [
            {
                category: "projects", // Mirror task access to projects
                relationField: "scopeId", // task.scopeId → projects._id
                strategy: "direct",
            },
            {
                category: "weddings", // Mirror task access to weddings
                relationField: "scopeId", // task.scopeId → weddings.scopeId
                strategy: "indirect",
                matchField: "scopeId",
            },
        ],
    } as AccessMirroringConfig,

    // Custom action hooks configuration
    customActionHooks: {
        showInterest: {
            type: "newItem",
            category: "interests",
            staticValues: {
                status: "pending",
                scope: "tasks",
            },
            userValues: {
                tenantId: "userTenant.tenantId._id",
                userTenantId: "userTenant._id",
            },
            valuesToUseForNewItem: [
                {
                    keyForNewItem: "scopeId",
                    keyToGetValueFrom: "_id",
                },
                {
                    keyForNewItem: "scope",
                    staticValue: "tasks",
                },
            ],
        },
        notifyVideographers: {
            type: "sendNotification",
            recipients: {
                type: "roles",
                roles: ["videographer"],
            },
            notification: {
                title: "New Task Available",
                message: "Check out this {kind} task: {title}",
                type: "info",
                priority: "high",
                linkTo: {
                    category: "videography_tasks",
                    itemId: "_id",
                },
            },
        },
    },

    // Membership notifications - notifies users when they get access to tasks
    /*membershipNotifications: {
        onCreate: {
            enabled: true,
            notification: {
                title: "Task Access Granted",
                message: "You've been added to task: {title}",
                type: "info",
                priority: "normal",
                linkTo: {
                    category: "videography_tasks",
                    itemId: "scopeId",
                },
            },
        },
    },*/
};

export default videography_tasks;
