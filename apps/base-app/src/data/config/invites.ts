import { defineCategoryConfig } from "@moix197/helpers";

const invites = defineCategoryConfig({
    data: {
        name: "invites",
        singularName: { en: "Invite", es: "Invitación" },
        pluralName: { en: "Invites", es: "Invitaciones" },
        hideFromNav: true,
    },
    dataSource: {
        create: "/api/generateWorkspaceInvite",
    },
    itemsTable: {
        values: [
            {
                key: "Email",
                label: { en: "Email", es: "Correo" },
                value: "account",
            },
            {
                key: "role",
                label: { en: "Role", es: "Rol" },
                value: "role",
            },
            {
                key: "status",
                label: { en: "Status", es: "Estado" },
                value: "status",
            },
            {
                key: "expires at",
                label: { en: "Expires at", es: "Expira el" },
                value: "expiresAt",
                className: "",
            },
        ],
    },
    beforeNew: [
        {
            type: "addValue",
            modifiedValues: [
                {
                    name: "expiresAt",
                    rule: "futureDate",
                    params: { days: 14 },
                },
            ],
            userValues: {
                createdBy: "userTenant._id",
                "createdByDisplay.name": "userTenant.display.name",
                "createdByDisplay.email": "userTenant.display.email",
            },
            staticValues: {
                status: "pending",
            },
        },
    ],
    forms: {
        read: {
            values: [
                { name: "role" },
                { name: "account" },
                { name: "status" },
                { name: "account" },
                { name: "expiresAt" },
            ],
        },
        create: {
            values: [
                {
                    name: "account",
                    label: { en: "Invitee Email", es: "Correo del Invitado" },
                    placeholder: {
                        en: "Enter the invited user email here",
                        es: "Ingresa el correo del usuario invitado aquí",
                    },
                    type: "text",
                    validation: "email",
                },
                {
                    name: "role",
                    label: { en: "Role", es: "Rol" },
                    type: "select",
                    validation: "text",
                    defaultValue: "user",
                    options: "roles",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "status",
                    label: { en: "Update Status", es: "Actualizar Estado" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "accepted", name: { en: "Accepted", es: "Aceptada" } },
                        { value: "declined", name: { en: "Declined", es: "Rechazada" } },
                        { value: "revoked", name: { en: "Revoked", es: "Revocada" } },
                        { value: "expired", name: { en: "Expired", es: "Expirada" } },
                    ],
                },
            ],
        },
    },
});

export default invites;
