import { defineCategoryConfig } from "@moix197/helpers";
import { FaUserCog } from "@react-icons/all-files/fa/FaUserCog";
// Relative import: the MCP server `require`s configs.ts without the `@/` alias.
import { languageName, SUPPORTED_LOCALES } from "../../config/languages";

/** Every language under its own name. */
const localeOptions = SUPPORTED_LOCALES.map((locale) => ({
    value: locale,
    name: { en: languageName(locale), es: languageName(locale) },
}));

const userPreferences = defineCategoryConfig({
    data: {
        name: "userPreferences",
        model: "userPreferences",
        singularName: { en: "User Preference", es: "Preferencia de Usuario" },
        pluralName: { en: "User Preferences", es: "Preferencias de Usuario" },
        icon: FaUserCog,
        hideFromNav: true,
        // Personal: owners must not get another member's preferences either.
        scope: "userOnly",
    },

    // Auto-populate user and tenant info from session (never from request body)
    beforeNew: [
        {
            type: "addValue",
            userValues: {
                userTenantId: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
            },
        },
        {
            type: "preventDuplicateCreate",
            category: "userPreferences",
            matchFields: {
                userTenantId: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
            },
            errorMessage: "A preferences document already exists for this user",
        },
    ],

    forms: {
        read: {
            values: [
                { name: "preferences" },
                { name: "userTenantId" },
                { name: "seqId" },
                { name: "_id" },
            ],
        },
        create: {
            values: [
                {
                    name: "preferences",
                    label: { en: "Preferences", es: "Preferencias" },
                    type: "hidden",
                    validation: "object",
                },
                {
                    name: "preferences.theme",
                    label: { en: "Theme", es: "Tema" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "light", name: { en: "Light", es: "Claro" } },
                        { value: "dark", name: { en: "Dark", es: "Oscuro" } },
                        { value: "system", name: { en: "System", es: "Sistema" } },
                    ],
                },
                {
                    name: "preferences.locale",
                    label: { en: "Locale", es: "Idioma" },
                    type: "select",
                    validation: "text",
                    options: localeOptions,
                },
            ],
        },
        update: {
            values: [
                {
                    name: "preferences",
                    label: { en: "Preferences", es: "Preferencias" },
                    type: "hidden",
                    validation: "object",
                },
                {
                    name: "preferences.theme",
                    label: { en: "Theme", es: "Tema" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "light", name: { en: "Light", es: "Claro" } },
                        { value: "dark", name: { en: "Dark", es: "Oscuro" } },
                        { value: "system", name: { en: "System", es: "Sistema" } },
                    ],
                },
                {
                    name: "preferences.locale",
                    label: { en: "Locale", es: "Idioma" },
                    type: "select",
                    validation: "text",
                    options: localeOptions,
                },
            ],
        },
    },

    optimisticUpdate: {
        enabled: true,
        retryOnError: true,
        debounceMs: 300,
    },

    broadcastOnUpdate: false,

    itemsTable: {
        values: [
            { key: "User", label: { en: "User", es: "Usuario" }, value: "userTenantId" },
            { key: "Updated", label: { en: "Updated", es: "Actualizado" }, value: "updatedAt", type: "date" },
        ],
    },
});

export default userPreferences;
