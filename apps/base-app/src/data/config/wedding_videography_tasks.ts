import { FaTasks } from "@react-icons/all-files/fa/FaTasks";
import { FaHandPaper } from "@react-icons/all-files/fa/FaHandPaper";
import { VisibilityConfig } from "@moix197/helpers/src/visibilitySystem";
import { AccessMirroringConfig } from "@moix197/helpers/src/accessMirroring";

const wedding_videography_tasks = {
    data: {
        name: "wedding_videography_tasks",
        model: "tasks",
        singularName: "Video Task",
        pluralName: "Video Tasks",
        icon: FaTasks,
        scope: "all", // Tenant-wide: all users see all tasks
        //navParent: "video_projects", // Nest under Video Projects
        navOrder: 1, // First child under parent
    },
    preventNewItemFromCategoryPage: true,
    // Post-creation behavior: Stay on page for batch task creation
    postCreationBehavior: {
        action: "redirect",
        delay: 5000,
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
            {
                key: "subkind",
                value: "subkind",
                className: "sm:justify-center",
            },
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
                kind: "filming",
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
                        {
                            key: "dataId",
                            value: "dataId",
                        },
                        {
                            key: "dataModel",
                            value: "dataModel",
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
                rel: "child_of",
                "from.kind": "tasks",
            },
            insertedItemValues: {
                "from.id": "_id", // Task ID
                "to.id": "scopeId", // Parent ID
                "to.kind": "scope", // Gets value from task.scope field
            },
            userValues: {
                tenantId: "userTenant.tenantId",
            },
        },
        {
            type: "newItem",
            category: "relationships",
            staticValues: {
                rel: "has_data",
                "from.kind": "tasks",
                "to.kind": "weddings",
            },
            insertedItemValues: {
                "from.id": "_id", // Task's own ID
            },
            userValues: {
                tenantId: "userTenant.tenantId",
            },
            fromDbValues: [
                {
                    name: "projects",
                    dynamicData: [{ key: "_id", value: "scopeId" }],
                    skipNotFound: true,
                    valuesToUse: [
                        { key: "to.id", value: "dataId" }, // project.data = weddingId
                    ],
                },
            ],
        },
        {
            type: "newItem",
            category: "relationships",
            condition: {
                path: "meta.segmentId",
                exists: true, // Only create relationship if task has segmentId
            },
            staticValues: {
                rel: "created_from",
                "from.kind": "tasks",
                "to.kind": "segments",
            },
            insertedItemValues: {
                "from.id": "_id", // Task ID
                "to.id": "meta.segmentId", // Segment ID from custom field
            },
            userValues: {
                tenantId: "userTenant.tenantId",
            },
        },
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
                    category: "wedding_videography_tasks",
                    itemId: "_id",
                },
            },
        },
        {
            type: "sendEmail",
            recipients: {
                type: "roles",
                roles: ["videographer"],
            },
            email: {
                subject: "New Task: {title}",
                body: `
                    <h2 style="margin: 0 0 8px 0; color: #111827; font-size: 24px; font-weight: 700;">
                        New Task Available
                    </h2>
                    <p style="margin: 0 0 24px 0; color: #6b7280; font-size: 16px;">
                        A new videography task has been added to your project
                    </p>

                    <div style="background: linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%); border-left: 4px solid #3b82f6; padding: 20px; margin: 24px 0; border-radius: 8px;">
                        <h3 style="margin: 0 0 12px 0; color: #1e40af; font-size: 18px; font-weight: 600;">
                            {title}
                        </h3>
                        <p style="margin: 0; color: #1e3a8a; font-size: 14px; line-height: 1.6;">
                            {description}
                        </p>
                    </div>

                    <table role="presentation" style="width: 100%; margin: 24px 0; border-collapse: collapse;">
                        <tr>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px; width: 35%;">
                                <strong>Project</strong>
                            </td>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                                {projectTitle}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px;">
                                <strong>Task Type</strong>
                            </td>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                                {kind}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px;">
                                <strong>Task Subtype</strong>
                            </td>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                                {subkind}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px;">
                                <strong>Priority</strong>
                            </td>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                                {priority}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 12px 0; color: #6b7280; font-size: 14px;">
                                <strong>Due Date</strong>
                            </td>
                            <td style="padding: 12px 0; color: #111827; font-size: 14px; font-weight: 500;">
                                {dueAt}
                            </td>
                        </tr>
                    </table>

                    <div style="margin: 32px 0; text-align: center;">
                        <a href="{BASE_URL}/dashboard/{tenantSlug}/wedding_videography_tasks/{_id}"
                           style="display: inline-block; padding: 14px 32px; background-color: #3b82f6; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 16px; box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);">
                            View Task &amp; Show Interest
                        </a>
                    </div>

                    <p style="margin: 24px 0 0 0; color: #6b7280; font-size: 14px; line-height: 1.6;">
                        Click "Show Interest" on the task page to apply. The project owner will review applications and grant access.
                    </p>
                `,
            },
        },
    ],

    afterDelete: [
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "from.id": "_id", // Delete relationships where task is the "from" side
                "from.kind": "tasks",
            },
        },
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "to.id": "_id", // Delete relationships where task is the "to" side
                "to.kind": "tasks",
            },
        },
    ],

    forms: {
        read: {
            values: [
                { name: "title" },
                { name: "kind" },
                { name: "subkind" },
                { name: "status" },
                { name: "priority" },
                { name: "deliverables" },
                { name: "description" },
                { name: "scope" },
                { name: "scopeId" },
                { name: "data" },
                { name: "dataId" },
                { name: "dueAt" },
                { name: "assignees" },
                { name: "checklist" },
                { name: "attachments" },
                { name: "visibility" },
                { name: "meta.segmentId" },
                { name: "_id" },
                { name: "seqId" },
            ],
        },
        create: {
            values: [
                {
                    name: "scopeId",
                    label: "Parent",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "meta.segmentId",
                    label: "Segment ID",
                    type: "hidden",
                    validation: "objectId",
                    required: false,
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
                    defaultValue: "edit",
                    options: [
                        { value: "filming", name: "Filming" },
                        { value: "edit", name: "Video Editing" },
                        { value: "audio", name: "Audio" },
                        { value: "graphics", name: "Graphics/Animation" },
                        { value: "review", name: "Client Review" },
                        { value: "backup", name: "Backup/Archive" },
                        { value: "other", name: "Other" },
                    ],
                },
                {
                    name: "subkind",
                    label: "Task Subtype",
                    type: "select",
                    validation: "text",
                    required: false,
                    defaultValue: "rehearsal",
                    options: [
                        // Filming subtypes
                        /* { value: "rehearsal", name: "Rehearsal" },
                        { value: "ceremony", name: "Ceremony" },
                        { value: "reception", name: "Reception" },
                        { value: "getting_ready", name: "Getting Ready" },
                        { value: "first_look", name: "First Look" },
                        { value: "event", name: "Event" },
                        { value: "other", name: "Other" },*/
                        { value: "teaser", name: "Teaser" },
                        { value: "highlight", name: "Highlight Film" },
                        { value: "short", name: "Short Film" },
                        { value: "documentary", name: "Documentary Film" },
                        { value: "social", name: "Social Media Edit" },
                        { value: "love_story", name: "Love Story" },
                        { value: "proposal", name: "Proposal Video" },
                        { value: "raw", name: "Raw Footage" },
                        { value: "other", name: "Other" },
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
                        { value: "ready", name: "Ready" },
                        { value: "in_progress", name: "In Progress" },
                        { value: "qa", name: "QA" },
                        { value: "review", name: "Client Review" },
                        { value: "done", name: "Done" },
                        { value: "canceled", name: "Canceled" },
                        { value: "need", name: "Need Information" },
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
        },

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
                            category: "wedding_videography_tasks",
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
                    name: "weddings",
                    relatedValue: "scopeId",
                    passedValue: "scopeId",
                    showAtMain: true,
                    /*showAsArrayList: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [{ key: "city", value: "city" }],
                    },*/
                    // Filter segments array to only show the segment this task was created from
                    arrayFilter: {
                        arrayField: "segments",
                        arrayIdField: "_id",
                        strategy: "field",
                        sourceField: "meta.segmentId",
                        fallbackBehavior: "show_all", // Show all segments for old tasks without segmentId
                    },
                },
                {
                    name: "memberships",
                    label: "Users Access",
                    relatedValue: "scopeId",
                    renderGroup: {
                        id: "taskManagement",
                        label: "Task Management",
                        items: ["interests", "memberships"],
                        tabs: {
                            interests: "Applications",
                            memberships: "Team Access",
                        },
                    },
                    useInlineForm: true,
                    showAtMainTop: true,
                    passedValue: "_id",
                    showListInput: true,
                    allowAddNew: true,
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
                    name: "interests",
                    label: "Task applications",
                    showAtMainTop: true,
                    relatedValue: "scopeId",
                    passedValue: "_id",
                    showListInput: true,
                    allowAddNew: false, // Only accept/decline existing interests
                    partOfGroup: "taskManagement",
                    badgeIndicator: {
                        field: "status",
                        value: "pending",
                        color: "yellow",
                        label: "NEW",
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
                {
                    name: "comments",
                    label: "Comments",
                    showAtMain: true,
                    customComponent: "CommentList",
                    relatedValue: "scopeId",
                    passedValue: "_id",
                    componentProps: {
                        parentScope: "tasks",
                    },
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
                /* {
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
                },*/
                {
                    name: "kind",
                    label: "Task Type",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "pre_production", name: "Pre-Production" },
                        { value: "filming", name: "Filming" },
                        { value: "edit", name: "Video Editing" },
                        { value: "audio", name: "Audio" },
                        { value: "graphics", name: "Graphics/Animation" },
                        { value: "backup", name: "Backup/Archive" },
                        { value: "other", name: "Other" },
                    ],
                },
                {
                    name: "subkind",
                    label: "Task Subtype",
                    type: "select",
                    validation: "text",
                    required: false,
                    options: [
                        // Filming subtypes
                        /*{ value: "rehearsal", name: "Rehearsal" },
                        { value: "ceremony", name: "Ceremony" },
                        { value: "reception", name: "Reception" },
                        { value: "getting_ready", name: "Getting Ready" },
                        { value: "first_look", name: "First Look" },
                        { value: "event", name: "Event" },
                        { value: "other", name: "Other" },*/
                        { value: "teaser", name: "Teaser" },
                        { value: "highlight", name: "Highlight" },
                        { value: "short", name: "Short Film" },
                        { value: "documentary", name: "Documentary film" },
                        { value: "social", name: "Social media edit" },
                        { value: "love_story", name: "Love Story" },
                        { value: "proposal", name: "Proposal Video" },
                        { value: "other", name: "Other" },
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
                message: "Check out this {kind} - {subkind} task: {title}",
                type: "info",
                priority: "high",
                linkTo: {
                    category: "wedding_videography_tasks",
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
                    category: "wedding_videography_tasks",
                    itemId: "scopeId",
                },
            },
        },
    },*/
};

export default wedding_videography_tasks;
