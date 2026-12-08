import { defineCategoryConfig } from "@moix197/helpers";
const comments = defineCategoryConfig({
    data: {
        name: "comments",
        singularName: { en: "Comment", es: "Comentario" },
        pluralName: { en: "Comments", es: "Comentarios" },
        hideFromNav: true,
        scope: "related",
    },
    beforeNew: [
        {
            type: "addValue",
            userValues: {
                createdBy: "userTenant._id",
                "createdByDisplay.name": "userTenant.display.name",
                "createdByDisplay.email": "userTenant.display.email",
                tenantId: "userTenant.tenantId",
            },
        },
    ],
    afterNew: [
        /*{
            type: "sendNotification",
            recipients: {
                type: "relatedMembers",
                relationField: "scopeId",
                scope: "scope",
            },
            notification: {
                title: { en: "New comment", es: "Nuevo comentario" },
                message: { en: "{createdByDisplay.name} commented", es: "{createdByDisplay.name} comentó" },
                type: "info",
                priority: "low",
                linkTo: {
                    category: "{scope}",
                    itemId: "scopeId",
                },
            },
        },*/
        {
            type: "sendNotification",
            recipients: {
                type: "specificUsers",
                fields: ["mentions.*.subjectId"],
            },
            notification: {
                title: { en: "You were mentioned", es: "Te mencionaron" },
                message: { en: "{createdByDisplay.name} mentioned you in a comment", es: "{createdByDisplay.name} te mencionó en un comentario" },
                type: "info",
                priority: "normal",
                linkTo: {
                    category: "{scope}",
                    itemId: "scopeId",
                },
            },
        },
    ],
    afterDelete: [
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "from.id": "_id",
                "from.kind": "comments",
            },
        },
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "to.id": "_id",
                "to.kind": "comments",
            },
        },
    ],
    forms: {
        read: {
            values: [
                { name: "_id" },
                { name: "tenantId" },
                { name: "scope" },
                { name: "scopeId" },
                { name: "parentId" },
                { name: "createdAt" },
                { name: "body" },
                { name: "visibilityy" },
                { name: "createdBy" },
                { name: "createdByDisplay" },
            ],
        },
        create: {
            values: [
                {
                    name: "scope",
                    type: "hidden",
                    validation: "text",
                },
                {
                    name: "scopeId",
                    type: "hidden",
                    validation: "text",
                },
                {
                    name: "parentId",
                    type: "hidden",
                    validation: "text",
                },
                {
                    name: "body",
                    label: { en: "Comment", es: "Comentario" },
                    type: "textarea",
                    validation: "richText",
                    placeholder: {
                        en: "Write a comment...",
                        es: "Escribe un comentario...",
                    },
                },
                {
                    name: "mentions",
                    type: "hidden",
                    validation: "mentionsArray",
                },
                {
                    name: "visibility",
                    label: { en: "Visibility", es: "Visibilidad" },
                    type: "select",
                    validation: "text",
                    defaultValue: "team",
                    options: [
                        { value: "internal", name: { en: "Internal Only", es: "Solo interno" } },
                        { value: "team", name: { en: "Team", es: "Equipo" } },
                        { value: "assignees", name: { en: "Assignees Only", es: "Solo asignados" } },
                        { value: "client", name: { en: "Visible to Client", es: "Visible para el cliente" } },
                    ],
                },
            ],
        },
        update: {
            values: [
                {
                    name: "body",
                    label: { en: "Comment", es: "Comentario" },
                    type: "textarea",
                    validation: "richText",
                },
                {
                    name: "visibility",
                    label: { en: "Visibility", es: "Visibilidad" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "internal", name: { en: "Internal Only", es: "Solo interno" } },
                        { value: "team", name: { en: "Team", es: "Equipo" } },
                        { value: "assignees", name: { en: "Assignees Only", es: "Solo asignados" } },
                        { value: "client", name: { en: "Visible to Client", es: "Visible para el cliente" } },
                    ],
                },
            ],
        },
    },
});

export default comments;
