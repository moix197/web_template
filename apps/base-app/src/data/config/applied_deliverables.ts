import { FaFileAlt } from "@react-icons/all-files/fa/FaFileAlt";
import { defineCategoryConfig } from "@moix197/helpers";

const applied_deliverables = defineCategoryConfig({
  data: {
    name: "applied_deliverables",
    singularName: { en: "Deliverable", es: "Entregable" },
    pluralName: { en: "Deliverables", es: "Entregables" },
    icon: FaFileAlt,
    hideFromNav: false,
  },

  itemsTable: {
    groupBy: "status",
    groupOrder: ["draft", "in_progress", "sent", "revision", "approved"],
    values: [
      { key: "Deliverable", label: { en: "Deliverable", es: "Entregable" }, value: "deliverableName", className: "col-span-2" },
      {
        key: "Version",
        label: { en: "Version", es: "Versión" },
        value: "currentVersion",
        className: "sm:justify-center",
      },
      {
        key: "Assigned",
        label: { en: "Assigned", es: "Asignado" },
        value: "assignedToDisplay.name",
        className: "sm:justify-center",
      },
      { key: "Status", label: { en: "Status", es: "Estado" }, value: "status", className: "sm:justify-center" },
      {
        key: "Sent On",
        label: { en: "Sent On", es: "Enviado el" },
        value: "appliedAt",
        type: "date",
        className: "sm:justify-center",
      },
      {
        key: "Actions",
        label: { en: "Actions", es: "Acciones" },
        value: "actions",
        type: "quickMenu",
        className: "sm:justify-center",
      },
    ],
  },

  beforeNew: [
    {
      type: "addValue",
      userValues: {
        appliedBy: "userTenant._id",
        tenantId: "userTenant.tenantId._id",
        "appliedByDisplay.name": "userTenant.display.name",
        "appliedByDisplay.email": "userTenant.display.email",
      },
      staticValues: {
        status: "draft",
        scope: "projects",
        currentVersion: 1,
      },
      modifiedValues: [{ name: "appliedAt", rule: "now" }],
      fromDbValues: [
        {
          name: "{scope}",
          dynamicData: [
            {
              key: "_id",
              value: "scopeId",
            },
          ],
          skipNotFound: false,
          valuesToUse: [{ key: "projectTitle", value: "title" }],
        },
        {
          name: "deliverables",
          dynamicData: [
            {
              key: "_id",
              value: "deliverableId",
            },
          ],
          valuesToUse: [
            {
              key: "deliverableName",
              value: "name",
            },
          ],
        },
      ],
    },
  ],

  afterNew: [
    // Push v1 version entry into versions array
    {
      type: "updateItem",
      category: "applied_deliverables",
      filter: {
        _id: "_id",
      },
      staticValues: {
        $push: {
          versions: { version: 1, status: "draft" },
        },
      },
    },
    // Auto-create linked edit task
    {
      type: "newItem",
      category: "wedding_videography_tasks",
      modelKey: "tasks",
      triggerAfterHooks: true,
      staticValues: {
        scope: "projects",
        kind: "edit",
        status: "todo",
        priority: "normal",
        visibility: "private",
      },
      insertedItemValues: {
        scopeId: "scopeId",
        "meta.deliverableId": "_id",
        title: "{projectTitle} - {deliverableName}",
      },
      userValues: {
        tenantId: "userTenant.tenantId._id",
      },
    },
    // Create relationship deliverable → project
    {
      type: "newItem",
      category: "relationships",
      staticValues: {
        rel: "applied_to",
        "from.kind": "applied_deliverables",
      },
      insertedItemValues: {
        "from.id": "_id",
        "to.id": "scopeId",
        "to.kind": "scope",
      },
      userValues: {
        tenantId: "userTenant.tenantId",
      },
    },
  ],

  afterDelete: [
    {
      type: "deleteItem",
      category: "relationships",
      filter: {
        "from.id": "_id",
        "from.kind": "applied_deliverables",
      },
    },
    {
      type: "deleteItem",
      category: "relationships",
      filter: {
        "to.id": "_id",
        "to.kind": "applied_deliverables",
      },
    },
  ],

  forms: {
    read: {
      values: [
        { name: "scope" },
        { name: "scopeId" },
        { name: "deliverableId" },
        { name: "deliverableName" },
        { name: "content" },
        { name: "status" },
        { name: "currentVersion" },
        { name: "versions" },
        { name: "assignedTo" },
        { name: "assignedToDisplay" },
        { name: "appliedByDisplay" },
        { name: "appliedAt" },
      ],
    },
    create: {
      values: [
        {
          name: "deliverableId",
          label: { en: "Select Deliverable", es: "Seleccionar Entregable" },
          type: "searchableSelect",
          allowAddNew: true,
          validation: "text",
          keyToUseAsValue: "_id",
          keyToDisplay: "name",
          options: "deliverables",
          optionsFilter: {
            key: "status",
            value: "active",
          },
          required: true,
        },
        {
          name: "deliverableName",
          type: "hidden",
          validation: "textAllowEmptyString",
        },
        {
          name: "scopeId",
          type: "hidden",
          validation: "textAllowEmptyString",
        },
        {
          name: "scope",
          type: "hidden",
          validation: "textAllowEmptyString",
        },
      ],
    },
    update: {
      beforeUpdate: [
        {
          type: "addValue",
          triggerFields: ["assignedTo"],
          fromDbValues: [
            {
              name: "contacts",
              dynamicData: [
                { key: "_id", value: "assignedTo" },
                { key: "tenantId", value: "tenantId" },
              ],
              valuesToUse: [
                { key: "assignedToDisplay.name", value: "displayName" },
                { key: "assignedToDisplay.email", value: "email" },
              ],
            },
          ],
        },
        // Status transition guard: only allow valid transitions
        {
          type: "validateStatusTransition",
          triggerFields: ["status"],
          category: "applied_deliverables",
          field: "status",
          lookupFilter: { _id: "_id" },
          allowedTransitions: {
            draft: ["in_progress"],
            in_progress: ["sent", "draft"],
            sent: ["approved", "revision"],
            revision: ["in_progress"],
            approved: ["in_progress", "sent", "revision"],
          },
          errorMessage: "This status transition is not allowed.",
        },
      ],
      afterUpdate: [
        // Atomic version creation when status changes to "revision"
        {
          type: "atomicVersionCreate",
          triggerFields: ["status"],
          condition: { path: "status", equals: "revision" },
          category: "applied_deliverables",
          modelKey: "applied_deliverables",
          maxVersions: 20,
        },
      ],
      values: [
        {
          name: "assignedTo",
          label: { en: "Assigned To", es: "Asignado a" },
          type: "searchableSelect",
          validation: "textAllowEmptyString",
          keyToUseAsValue: "_id",
          keyToDisplay: "email",
          options: "contacts",
          optionsFilter: { key: "roles", value: "vendor" },
        },
        {
          name: "content",
          label: { en: "Content", es: "Contenido" },
          placeholder: { en: "Paste the deliverable content sent to the client", es: "Pega el contenido del entregable enviado al cliente" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "status",
          label: { en: "Status", es: "Estado" },
          type: "select",
          validation: "text",
          allowedTransitions: {
            draft: ["in_progress"],
            in_progress: ["sent", "draft"],
            sent: ["approved", "revision"],
            revision: ["in_progress"],
            approved: ["in_progress", "sent", "revision"],
          },
          options: [
            { value: "draft", name: { en: "Draft", es: "Borrador" } },
            { value: "in_progress", name: { en: "In Progress", es: "En Progreso" } },
            { value: "sent", name: { en: "Sent", es: "Enviado" } },
            { value: "approved", name: { en: "Approved", es: "Aprobado" } },
            { value: "revision", name: { en: "Revision", es: "Revisión" } },
          ],
        },
      ],
      fieldList: [
        {
          name: "versions",
          sectionTitle: { en: "Version History", es: "Historial de Versiones" },
          sectionTitleSingular: { en: "Version", es: "Versión" },
          useDrawerToUpdate: true,
          itemsTable: {
            displayMode: "timeline",
            allowDisplayModeToggle: true,
            highlight: ["latest"],
            values: [
              { key: "Version", label: { en: "Version", es: "Versión" }, value: "version", prefix: "V" },
              {
                key: "Status",
                label: { en: "Status", es: "Estado" },
                value: "status",
                type: "badge",
                className: "sm:justify-center",
              },
              {
                key: "Assigned",
                label: { en: "Assigned", es: "Asignado" },
                value: "assignedToDisplay.name",
                className: "sm:justify-center",
              },
              {
                key: "Sent",
                label: { en: "Sent", es: "Enviado" },
                value: "sentAt",
                type: "date",
                className: "sm:justify-center",
              },
              {
                key: "Actions",
                label: { en: "Actions", es: "Acciones" },
                value: "actions",
                type: "quickMenu",
                className: "sm:justify-center",
              },
            ],
          },
          values: [
            {
              name: "status",
              label: { en: "Status", es: "Estado" },
              type: "select",
              validation: "text",
              options: [
                { value: "draft", name: { en: "Draft", es: "Borrador" } },
                { value: "in_progress", name: { en: "In Progress", es: "En Progreso" } },
                { value: "sent", name: { en: "Sent", es: "Enviado" } },
                { value: "approved", name: { en: "Approved", es: "Aprobado" } },
                { value: "revision", name: { en: "Revision", es: "Revisión" } },
              ],
            },
            {
              name: "content",
              label: { en: "Content", es: "Contenido" },
              placeholder: { en: "Version content or deliverable link", es: "Contenido de la versión o enlace al entregable" },
              type: "textarea",
              validation: "textAllowEmptyString",
            },
            {
              name: "feedback",
              label: { en: "Client Feedback", es: "Comentarios del Cliente" },
              placeholder: { en: "Feedback from client on this version", es: "Comentarios del cliente sobre esta versión" },
              type: "textarea",
              validation: "textAllowEmptyString",
            },
            {
              name: "assignedTo",
              label: { en: "Assigned To", es: "Asignado a" },
              type: "searchableSelect",
              validation: "textAllowEmptyString",
              keyToUseAsValue: "_id",
              keyToDisplay: "email",
              options: "contacts",
              optionsFilter: { key: "roles", value: "vendor" },
            },
          ],
          beforeUpdate: [
            {
              type: "addValue",
              triggerFields: ["assignedTo"],
              condition: { path: "assignedTo", exists: true },
              fromDbValues: [
                {
                  name: "contacts",
                  skipNotFound: true,
                  dynamicData: [
                    { key: "_id", value: "assignedTo" },
                    { key: "tenantId", value: "tenantId" },
                  ],
                  valuesToUse: [
                    { key: "assignedToDisplay.name", value: "displayName" },
                    { key: "assignedToDisplay.email", value: "email" },
                  ],
                },
              ],
            },
            {
              type: "addValue",
              triggerFields: ["assignedTo"],
              condition: { path: "assignedTo", exists: false },
              staticValues: {
                "assignedToDisplay.name": null,
                "assignedToDisplay.email": null,
              },
            },
            {
              type: "addValue",
              triggerFields: ["status"],
              condition: { path: "status", equals: "sent" },
              modifiedValues: [{ name: "sentAt", rule: "now" }],
            },
          ],
        },
      ],
    },
  },
});

export default applied_deliverables;
