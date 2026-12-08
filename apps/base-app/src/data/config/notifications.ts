import { defineCategoryConfig } from "@moix197/helpers";
import { FaBell } from "@react-icons/all-files/fa/FaBell";

const notifications = defineCategoryConfig({
    data: {
        name: "notifications",
        singularName: { en: "Notification", es: "Notificación" },
        pluralName: { en: "Notifications", es: "Notificaciones" },
        icon: FaBell,
        scopeField: "recipientId", // Scope by recipientId instead of default userTenantId
        scope: "userOnly",
        hideFromNav: true, // Don't show in sidebar navigation
    },

    itemsTable: {
        values: [{ key: "type", value: "type" }],
    },

    forms: {
        read: {
            values: [
                { name: "recipientId" },
                { name: "recipientDisplay" },
                { name: "senderId" },
                { name: "senderDisplay" },
                { name: "title" },
                { name: "message" },
                { name: "type" },
                { name: "priority" },
                { name: "relatedItem" },
                { name: "read" },
                { name: "readAt" },
                { name: "createdAt" },
                { name: "tenantId" },
            ],
        },

        // No "new" form - notifications are created only via hooks
        // Users cannot manually create notifications through the UI

        update: {
            values: [
                {
                    name: "read",
                    type: "hidden",
                    validation: "boolean",
                },
                {
                    name: "readAt",
                    type: "hidden",
                    validation: "date",
                },
            ],
        },
    },
});

export default notifications;
