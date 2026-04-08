import { FaEnvelope } from "@react-icons/all-files/fa/FaEnvelope";
import { FaCog } from "@react-icons/all-files/fa/FaCog";

const emailIntegrations = {
  data: {
    name: "emailIntegrations",
    singularName: "Email Integration Setting",
    pluralName: "Email Integration Settings",
    icon: FaCog,
    hideFromNav: true,
    navParent: "emails",
    navParentDef: {
      key: "emails",
      label: "Emails",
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
    label: "Connect Gmail",
    icon: "FaEnvelope",
    actionType: "backendAction",
    endpoint: "/api/email/connect/gmail",
    responseAction: "openInNewTab",
    responseField: "authUrl",
  },
  itemsTable: {
    values: [
      { key: "email", value: "email" },
      {
        key: "provider",
        value: "provider",
        className: "sm:justify-center",
      },
      {
        key: "status",
        value: "status",
        className: "sm:justify-center",
      },
      {
        key: "Actions",
        value: "actions",
        type: "quickMenu",
      },
    ],
    customActions: [
      {
        label: "Disconnect",
        title: "Disconnect email integration",
        popoverText: "Disconnect",
        icon: "FaTimes",
        color: "red",
        actionType: "updateField",
        field: "status",
        value: "disconnected",
        showWhen: { field: "status", equals: "connected" },
        confirmModal: {
          active: true,
          titleText: "Disconnect this email integration?",
          bodyText:
            "This will stop syncing emails from this account. You can reconnect later.",
          confirmText: "Disconnect",
          closeText: "Cancel",
        },
      },
      {
        label: "Reconnect",
        title: "Reconnect email integration",
        popoverText: "Reconnect",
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
            { value: "connected", name: "Connected" },
            { value: "disconnected", name: "Disconnected" },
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
          sectionTitle: "AI Context",
          sectionTitleSingular: "AI Context",
          allowAddNew: true,
          useDrawerToUpdate: true,
          itemsTable: {
            displayMode: "list",
            allowDisplayModeToggle: true,
            values: [
              { key: "Instructions", value: "content" },
              {
                key: "Status",
                value: "status",
                type: "badge",
                className: "sm:justify-center",
              },
              {
                key: "Actions",
                value: "actions",
                type: "quickMenu",
                className: "!col-span-2 sm:justify-center",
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
};

export default emailIntegrations;
