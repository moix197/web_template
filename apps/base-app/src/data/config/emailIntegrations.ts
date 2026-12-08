import { defineCategoryConfig } from "@moix197/helpers";
import { FaEnvelope } from "@react-icons/all-files/fa/FaEnvelope";
import { FaCog } from "@react-icons/all-files/fa/FaCog";

const emailIntegrations = defineCategoryConfig({
  data: {
    name: "emailIntegrations",
    singularName: {
      en: "Email Integration Setting",
      es: "Configuración de integración de correo",
    },
    pluralName: {
      en: "Email Integration Settings",
      es: "Configuraciones de integración de correo",
    },
    icon: FaCog,
    hideFromNav: true,
    navParent: "emails",
    navParentDef: {
      key: "emails",
      label: { en: "Emails", es: "Correos" },
      icon: FaEnvelope,
      navOrder: 10,
      actions: [{ icon: FaCog, href: "emailIntegrations" }],
    },
  },
  preventNewItemFromCategoryPage: true,
  afterDelete: [
    {
      type: "deleteItem",
      category: "aiContexts",
      filter: {
        scope: "emailIntegrations",
        scopeId: "_id",
      },
    },
  ],
  createAction: {
    label: { en: "Connect Gmail", es: "Conectar Gmail" },
    icon: "FaEnvelope",
    actionType: "backendAction",
    endpoint: "/api/email/connect/gmail",
    responseAction: "openInNewTab",
    responseField: "authUrl",
  },
  itemsTable: {
    values: [
      { key: "email", label: { en: "Email", es: "Correo" }, value: "email" },
      {
        key: "provider",
        label: { en: "Provider", es: "Proveedor" },
        value: "provider",
        className: "sm:justify-center",
      },
      {
        key: "status",
        label: { en: "Status", es: "Estado" },
        value: "status",
        className: "sm:justify-center",
      },
      {
        key: "Actions",
        label: { en: "Actions", es: "Acciones" },
        value: "actions",
        type: "quickMenu",
      },
    ],
    customActions: [
      {
        label: { en: "Disconnect", es: "Desconectar" },
        title: {
          en: "Disconnect email integration",
          es: "Desconectar integración de correo",
        },
        popoverText: { en: "Disconnect", es: "Desconectar" },
        icon: "FaTimes",
        color: "red",
        actionType: "updateField",
        field: "status",
        value: "disconnected",
        showWhen: { field: "status", equals: "connected" },
        confirmModal: {
          active: true,
          titleText: {
            en: "Disconnect this email integration?",
            es: "¿Desconectar esta integración de correo?",
          },
          bodyText: {
            en: "This will stop syncing emails from this account. You can reconnect later.",
            es: "Esto detendrá la sincronización de correos de esta cuenta. Podrás reconectar más tarde.",
          },
          confirmText: { en: "Disconnect", es: "Desconectar" },
          closeText: { en: "Cancel", es: "Cancelar" },
        },
      },
      {
        label: { en: "Reconnect", es: "Reconectar" },
        title: {
          en: "Reconnect email integration",
          es: "Reconectar integración de correo",
        },
        popoverText: { en: "Reconnect", es: "Reconectar" },
        icon: "FaRedo",
        color: "green",
        actionType: "backendAction",
        endpoint: "/api/email/connect/gmail",
        responseAction: "openInNewTab",
        responseField: "authUrl",
        showWhen: { field: "status", equals: "disconnected" },
      },
    ],
  },
  forms: {
    read: {
      values: [
        { name: "email" },
        { name: "provider" },
        { name: "status" },
        { name: "syncStatus" },
        { name: "watchExpiry" },
      ],
    },
    update: {
      values: [
        {
          name: "status",
          type: "select",
          validation: "text",
          options: [
            { value: "connected", name: { en: "Connected", es: "Conectado" } },
            { value: "disconnected", name: { en: "Disconnected", es: "Desconectado" } },
          ],
        },
        {
          name: "disconnectReason",
          type: "text",
          validation: "textAllowEmptyString",
        },
      ],
      related: [
        {
          name: "aiContexts",
          showAtMain: true,
          showAsArrayList: true,
          relatedValue: "scopeId",
          passedValue: "_id",
          sectionTitle: { en: "AI Context", es: "Contexto de IA" },
          sectionTitleSingular: { en: "AI Context", es: "Contexto de IA" },
          allowAddNew: true,
          useDrawerToUpdate: true,
          itemsTable: {
            displayMode: "list",
            allowDisplayModeToggle: true,
            values: [
              { key: "Instructions", value: "content", label: { en: "Instructions", es: "Instrucciones" } },
              {
                key: "Status",
                value: "status",
                type: "badge",
                className: "sm:justify-center",
                label: { en: "Status", es: "Estado" },
              },
              {
                key: "Actions",
                value: "actions",
                type: "quickMenu",
                className: "!col-span-2 sm:justify-center",
                label: { en: "Actions", es: "Acciones" },
              },
            ],
          },
          additionalDataValues: {
            scope: "emailIntegrations",
          },
        },
      ],
      beforeUpdate: [
        {
          type: "addValue",
          triggerFields: ["status"],
          condition: { path: "status", equals: "disconnected" },
          staticValues: { disconnectReason: "manual" },
        },
      ],
    },
  },
});

export default emailIntegrations;
