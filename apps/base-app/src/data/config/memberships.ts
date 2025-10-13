import { FaUsers } from "@react-icons/all-files/fa/FaUsers";

const memberships = {
    data: {
        name: "memberships",
        singularName: "Access",
        pluralName: "Access",
        hideFromNav: true,
        icon: FaUsers,
    },

    itemsTable: {
        values: [],
    },

    beforeNew: [
        {
            type: "addValue",
            staticValues: {
                direct: true,
                taskCount: 1,
            },
            fromDbValues: [
                /*{
                    name: "{scope}", // Dynamic: validates scope exists
                    dynamicData: [
                        {
                            key: "_id",
                            value: "scopeId",
                        },
                    ],
                    skipNotFound: false, // Throws error if scopeId not found
                    valuesToUse: [], // Just validate, don't extract values
                },*/

                {
                    name: "userTenants",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "userId",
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

    afterNew: [
        // Send notification when user is granted access to any item
        // Works for all scopes: tasks, projects, weddings, etc.
        {
            type: "sendNotification",
            recipients: {
                type: "specificUsers",
                fields: ["userId"],
            },
            // Fetch the scope item to get its title
            fromDbValues: [
                {
                    name: "{scope}",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "scopeId",
                        },
                    ],
                    valuesToUse: [
                        {
                            key: "_scopeItemTitle",
                            value: "title",
                        },
                    ],
                },
            ],
            notification: {
                title: "Access Granted",
                message: "You've been granted access to: {_scopeItemTitle}",
                type: "info",
                priority: "normal",
                linkTo: {
                    category: "{scope}",
                    itemId: "scopeId",
                },
            },
        },
    ],

    forms: {
        read: {
            values: [
                { name: "scope" },
                { name: "scopeId" },
                { name: "userId" },
                { name: "userDisplay" },
                { name: "role" },
                { name: "direct" },
                { name: "taskCount" },
                { name: "tenantId" },
            ],
        },
        new: [
            {
                name: "scope",
                type: "hidden",
                validation: "textAllowEmptyString",
            },
            {
                name: "scopeId",
                type: "hidden",
                validation: "textAllowEmptyString",
            },
            {
                name: "userId",
                label: "User",
                type: "searchableSelect",
                validation: "text",
                keyToUseAsValue: "_id",
                keyToDisplay: "display.email",
                options: "userTenants",
                required: true,
            },
        ],
        update: {
            values: [
                /*{
                    name: "role",
                    label: "Role",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "assignee", name: "Assignee" },
                        { value: "viewer", name: "Viewer" },
                        { value: "owner", name: "Owner" },
                        { value: "creator", name: "Creator" },
                        { value: "editor", name: "Editor" },
                    ],
                },*/
                /*{
                    name: "direct",
                    label: "Direct Assignment",
                    type: "toggle",
                    validation: "boolean",
                    helpText:
                        "Direct = manually assigned. Inherited = access from related items.",
                },*/
            ],
        },
    },
};

export default memberships;
