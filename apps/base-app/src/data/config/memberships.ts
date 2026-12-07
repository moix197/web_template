import { FaUsers } from "@react-icons/all-files/fa/FaUsers";
import { defineCategoryConfig } from "@moix197/helpers";

const memberships = defineCategoryConfig({
    data: {
        name: "memberships",
        singularName: { en: "Access", es: "Acceso" },
        pluralName: { en: "Access", es: "Accesos" },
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

    afterNew: [
        {
            type: "newItem",
            category: "relationships",
            staticValues: {
                rel: "member_of",
                "from.kind": "userTenants",
            },
            insertedItemValues: {
                "from.id": "userTenantId", // UserTenant ID
                "to.id": "scopeId", // Parent ID
                "to.kind": "scope", // Gets value from membership.scope field
            },
            userValues: {
                tenantId: "userTenant.tenantId",
            },
        },
        // Send notification when user is granted access to any item
        // Works for all scopes: tasks, projects, weddings, etc.
        {
            type: "sendNotification",
            recipients: {
                type: "specificUsers",
                fields: ["userTenantId"],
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
                            key: "title",
                            value: "title",
                        },
                    ],
                },
            ],
            notification: {
                title: { en: "Access Granted", es: "Acceso otorgado" },
                message: { en: "You've been granted access to: {title}", es: "Se te ha otorgado acceso a: {title}" },
                type: "info",
                priority: "normal",
                linkTo: {
                    category: "{scope}",
                    itemId: "scopeId",
                },
            },
        },
        // Broadcast refetch to user so they see the item immediately
        {
            type: "broadcastRefetch",
        },
    ],

    afterDelete: [
        // Delete relationships where membership matches BOTH userTenant AND scope
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "from.id": "userTenantId", // Match userTenant
                "from.kind": "userTenants",
                "to.id": "scopeId", // Match the specific scope (project/task/etc)
                "to.kind": "scope", // Match the scope type dynamically
            },
        },
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "to.id": "userTenantId", // Match userTenant on "to" side
                "to.kind": "userTenants",
                "from.id": "scopeId", // Match the specific scope
                "from.kind": "scope", // Match the scope type dynamically
            },
        },
        // Broadcast refetch to user so item disappears from their UI
        // When membership is deleted, user loses access to the scope item
        // The refetch will trigger API call with security layers → item won't be returned
        {
            type: "broadcastRefetch",
        },
    ],

    forms: {
        read: {
            values: [
                { name: "scope" },
                { name: "scopeId" },
                { name: "userTenantId" },
                { name: "userDisplay" },
                { name: "role" },
                { name: "direct" },
                { name: "taskCount" },
                { name: "tenantId" },
            ],
        },
        create: {
            values: [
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
                    name: "userTenantId",
                    label: { en: "User", es: "Usuario" },
                    type: "searchableSelect",
                    validation: "text",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "display.email",
                    options: "userTenants",
                    required: true,
                },
                {
                    name: "role",
                    label: { en: "Role", es: "Rol" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "assignee", name: { en: "Assignee", es: "Asignado" } },
                        { value: "viewer", name: { en: "Viewer", es: "Espectador" } },
                        { value: "owner", name: { en: "Owner", es: "Propietario" } },
                        { value: "creator", name: { en: "Creator", es: "Creador" } },
                        { value: "editor", name: { en: "Editor", es: "Editor" } },
                    ],
                },
            ],
        },
        update: {
            values: [
                {
                    name: "role",
                    label: { en: "Role", es: "Rol" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "assignee", name: { en: "Assignee", es: "Asignado" } },
                        { value: "viewer", name: { en: "Viewer", es: "Espectador" } },
                        { value: "owner", name: { en: "Owner", es: "Propietario" } },
                        { value: "creator", name: { en: "Creator", es: "Creador" } },
                        { value: "editor", name: { en: "Editor", es: "Editor" } },
                        {
                            value: "lead_videographer",
                            name: { en: "Lead Videographer", es: "Videógrafo Principal" },
                        },
                        { value: "videographer", name: { en: "Videographer", es: "Videógrafo" } },
                    ],
                },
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
});

export default memberships;
