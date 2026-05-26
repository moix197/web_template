import { FaCamera } from "@react-icons/all-files/fa/FaCamera";
import { VisibilityConfig } from "@moix197/helpers/src/visibilitySystem";
import { AccessMirroringConfig } from "@moix197/helpers/src/accessMirroring";

//import { FaLayerGroup } from "@react-icons/all-files/fa/FaLayerGroup";

const videography_projects = {
  data: {
    name: "video_projects",
    model: "projects",
    singularName: { en: "Project", es: "Proyecto" },
    pluralName: { en: "Video Projects", es: "Proyectos de Video" },
    icon: FaCamera,
    //icon: FaLayerGroup,
    scope: "all",
    navOrder: 2, // Position in nav
  },

  // Enable assigned view toggle
  views: {
    enabled: true,
  },
  itemsTable: {
    initialLimit: 15,
    pageSize: 10,
    values: [
      { key: { en: "title", es: "título" }, value: "title" },
      { key: { en: "client", es: "cliente" }, value: "clientDisplay.name" },
      { key: { en: "event date", es: "fecha del evento" }, value: "eventDate", type: "date" },
      { key: { en: "stage", es: "etapa" }, value: "stage", className: "sm:justify-center" },
      {
        key: { en: "status", es: "estado" },
        value: "status",
        type: "badge",
        className: "sm:justify-center",
      },
      {
        key: { en: "actions", es: "acciones" },
        value: "actions",
        type: "quickMenu",
        className: "sm:justify-center",
      },
    ],
  },
  postCreationBehavior: {
    action: "redirect",
    delay: 5000,
    showToast: true,
    clearForm: true,
  },
  filters: {
    allowFilterByMember: true,
    upcoming: {
      dateField: "eventDate",
      excludeStatuses: ["cancelled", "completed"],
    },
  },
  beforeNew: [
    {
      type: "addValue",
      staticValues: {
        industry: "wedding_videography",
        eventDate: new Date(),
      },
      userValues: {
        createdBy: "userTenant._id",
        "createdByDisplay.email": "userTenant.display.email",
        "createdByDisplay.name": "userTenant.display.name",
        owner: "userTenant._id",
        "ownerDisplay.email": "userTenant.display.email",
        "ownerDisplay.name": "userTenant.display.name",
      },
      fromDbValues: [
        {
          name: "contacts",
          dynamicData: [
            {
              key: "_id",
              value: "client",
            },
          ],
          valuesToUse: [
            {
              key: "clientDisplay.name",
              value: "displayName",
            },
            {
              key: "clientDisplay.email",
              value: "email",
            },
          ],
        },
      ],
    },
  ],
  afterNew: [
    /*{
            type: "newItem",
            category: "tasks",
            staticValues: {
                scope: "projects",
            },
            insertedItemValues: {
                scopeId: "_id",
            },
            userValues: {
                createdBy: "userTenant._id",
                tenantId: "userTenant.tenantId",
                "createdByDisplay.email": "userTenant.display.email",
                "createdByDisplay.name": "userTenant.display.name",
            },
            staticValues: {
                kind: "shoot",
                status: "todo",
                priority: "normal",
            },
            modifiedValues: [
                {
                    name: "title",
                    rule: "appendText",
                    valueToUse: "title",
                    params: { appendValue: " - shoot task" },
                },
            ],
        },*/
    /*{
            type: "newItem",
            category: "tasks",
            triggerAfterHooks: true, // Enable recursive hooks - task will create relationship
            staticValues: {
                scope: "projects",
                kind: "edit",
                status: "todo",
                priority: "normal",
            },
            insertedItemValues: {
                scopeId: "_id",
            },
            userValues: {
                createdBy: "userTenant._id",
                tenantId: "userTenant.tenantId",
                "createdByDisplay.email": "userTenant.display.email",
                "createdByDisplay.name": "userTenant.display.name",
            },
            modifiedValues: [
                {
                    name: "title",
                    rule: "appendText",
                    valueToUse: "title",
                    params: { appendValue: " - edit task" },
                },
            ],
        },*/
    {
      type: "newItem",
      category: "weddings",
      triggerAfterHooks: true, // Enable recursive hooks - wedding will create relationship
      staticValues: {
        scope: "projects",
        eventDate: new Date(),
        timezone: "America/New_York",
      },
      insertedItemValues: {
        scopeId: "_id",
      },
      userValues: {
        tenantId: "userTenant.tenantId",
      },
    },
    {
      type: "updateItem",
      category: "projects",
      itemId: "_id",
      staticValues: {
        dataModel: "Wedding",
        startsAt: new Date(),
      },
      insertedItemValues: {
        dataId: "weddingsId",
      },
    },
    {
      type: "newItem",
      category: "memberships",
      triggerAfterHooks: true, // Enable recursive hooks - membership will create relationship
      staticValues: {
        scope: "projects",
        role: "owner",
        status: "active",
      },
      insertedItemValues: {
        scopeId: "_id",
      },
      userValues: {
        userTenantId: "userTenant._id",
        tenantId: "userTenant.tenantId",
        "userDisplay.email": "userTenant.display.email",
        "userDisplay.name": "userTenant.display.name",
      },
    },
  ],
  forms: {
    read: {
      values: [
        { name: "title" },
        { name: "clientDisplay" },
        { name: "documentReferences" },
        { name: "tenantId" },
        { name: "eventDate" },
        { name: "data" },
        { name: "dataId" },
        { name: "stage" },
        { name: "status" },
        { name: "priority" },
        { name: "client" },
        { name: "seqId" },
      ],
    },
    create: {
      values: [
        {
          name: "title",
          label: { en: "Title", es: "Título" },
          placeholder: { en: "Enter your title here", es: "Ingrese su título aquí" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "client",
          label: { en: "customer", es: "cliente" },
          type: "searchableSelect",
          validation: "textAllowEmptyString",
          keyToUseAsValue: "_id",
          keyToDisplay: "email",
          optionsFilter: {
            key: "roles",
            value: "customer",
          },
          options: "contacts",
          allowAddNew: true,
        },
        {
          name: "stage",
          label: { en: "stage", es: "etapa" },
          type: "select",
          defaultValue: "booked",
          validation: "text",
          options: [
            { value: "lead", name: { en: "lead", es: "prospecto" } },
            { value: "booked", name: { en: "booked", es: "reservado" } },
            { value: "planing", name: { en: "planing", es: "planificación" } },
            { value: "production", name: { en: "production", es: "producción" } },
            { value: "revision", name: { en: "revision", es: "revisión" } },
            { value: "delivered", name: { en: "delivered", es: "entregado" } },
            { value: "archived", name: { en: "archived", es: "archivado" } },
          ],
        },
        {
          name: "status",
          label: { en: "status", es: "estado" },
          type: "select",
          defaultValue: "active",
          validation: "text",
          options: [
            { value: "active", name: { en: "active", es: "activo" } },
            { value: "on_hold", name: { en: "on hold", es: "en espera" } },
            { value: "cancelled", name: { en: "cancelled", es: "cancelado" } },
            { value: "completed", name: { en: "completed", es: "completado" } },
          ],
        },
        {
          name: "priority",
          label: { en: "priority", es: "prioridad" },
          type: "select",
          validation: "text",
          defaultValue: "normal",
          options: [
            { value: "low", name: { en: "low", es: "baja" } },
            { value: "normal", name: { en: "normal", es: "normal" } },
            { value: "high", name: { en: "high", es: "alta" } },
            { value: "urgent", name: { en: "urgent", es: "urgente" } },
          ],
        },
      ],
    },
    update: {
      beforeUpdate: [
        {
          type: "addValue",
          triggerFields: ["client"],
          fromDbValues: [
            {
              name: "contacts",
              dynamicData: [
                {
                  key: "_id",
                  value: "client",
                },
              ],
              valuesToUse: [
                {
                  key: "clientDisplay.name",
                  value: "displayName",
                },
                {
                  key: "clientDisplay.email",
                  value: "email",
                },
              ],
            },
          ],
        },
      ],
      afterUpdate: [
        // Broadcast refetch when visibility changes
        // TODO: Optimize to use role-based websocket rooms (Option 3) to only broadcast to affected users
        //       Currently broadcasts to entire tenant room (simple but less efficient for large tenants)
        {
          type: "broadcastRefetch",
          category: "projects",
          triggerFields: ["visibility"],
        },
      ],
      related: [
        {
          name: "weddings",
          sectionTitle: { en: "Wedding", es: "Boda" },
          relatedValue: "scopeId",
          passedValue: "_id",
          //showAtMain: true,
          /*showAsArrayList: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [{ key: "city", value: "city" }],
                    },*/
        },
        {
          name: "shoot_sessions",
          sectionTitle: { en: "Shoot Sessions", es: "Sesiones de Filmación" },
          sectionTitleSingular: { en: "Shoot Session", es: "Sesión de Filmación" },
          relatedValue: "scopeId",
          passedValue: "_id",
          showAtMain: true,
          showAsArrayList: true,
          useDrawerToUpdate: true,
          itemsTable: {
            displayMode: "list",
            allowDisplayModeToggle: true,
            values: [
              { key: { en: "Label", es: "Etiqueta" }, value: "label" },
              {
                key: { en: "Kind", es: "Tipo" },
                value: "kind",
                className: "sm:justify-center",
              },
              {
                key: { en: "Date", es: "Fecha" },
                value: "date",
                type: "date",
                className: "sm:justify-center",
              },
              {
                key: { en: "Hours", es: "Horas" },
                value: "totalHours",
                className: "sm:justify-center",
              },
              {
                key: { en: "Status", es: "Estado" },
                value: "status",
                type: "badge",
                className: "sm:justify-center",
              },
              {
                key: { en: "Actions", es: "Acciones" },
                value: "actions",
                type: "quickMenu",
                className: "!col-span-2 sm:justify-center",
              },
            ],
          },
        },
        {
          name: "tasks",
          sectionTitle: { en: "Tasks", es: "Tareas" },
          relatedValue: "scopeId",
          passedValue: "_id",
          showAsArrayList: true,
          useDrawerToUpdate: true,
          itemsTable: {
            displayMode: "list",
            allowDisplayModeToggle: true,
            groupBy: "status",
            groupOrder: [
              "todo",
              "ready",
              "in_progress",
              "qa",
              "review",
              "need",
              "done",
              "canceled",
            ],
            allowGroupToggle: true,
            values: [
              { key: { en: "title", es: "título" }, value: "title" },
              {
                key: { en: "type", es: "tipo" },
                value: "kind",
                className: "sm:justify-center",
              },
              {
                key: { en: "subtype", es: "subtipo" },
                value: "subkind",
                className: "sm:justify-center",
              },
              {
                key: { en: "status", es: "estado" },
                value: "status",
                type: "badge",
                className: "sm:justify-center",
              },
              {
                key: { en: "dueAt", es: "vencimiento" },
                value: "dueAt",
                type: "date",
                className: "sm:justify-center",
              },
              {
                key: { en: "Actions", es: "Acciones" },
                value: "actions",
                type: "quickMenu",
                className: "!col-span-2 sm:justify-center",
              },
            ],
          },
        },
        {
          name: "applied_plans",
          relatedValue: "scopeId",
          useDrawerToUpdate: true,
          showAtMain: true,
          showAsArrayList: true,
          passedValue: "_id",
          sectionTitle: { en: "assigned Plan", es: "Plan asignado" },
          sectionTitleSingular: { en: "Plan", es: "Plan" },
          itemsTable: {
            displayMode: "list",
            allowDisplayModeToggle: true,
            values: [
              { key: { en: "Plan", es: "Plan" }, value: "planName" },
              {
                key: { en: "Base Price", es: "Precio Base" },
                value: "basePrice",
                className: "sm:justify-center",
              },
              {
                key: { en: "Agreed Total", es: "Total Acordado" },
                value: "agreedTotal",
                className: "sm:justify-center",
              },
              {
                key: { en: "Balance Due", es: "Saldo Pendiente" },
                value: "balanceDue",
                className: "sm:justify-center",
              },
              {
                key: { en: "Status", es: "Estado" },
                value: "status",
                type: "badge",
                className: "sm:justify-center",
              },
              {
                key: { en: "Actions", es: "Acciones" },
                value: "actions",
                type: "quickMenu",
                className: "!col-span-2 sm:justify-center",
              },
            ],
          },
        },
        {
          name: "applied_addons",
          sectionTitle: { en: "assigned Addons", es: "Complementos asignados" },
          sectionTitleSingular: { en: "Addon", es: "Complemento" },
          relatedValue: "scopeId",
          passedValue: "_id",
          showAtMain: true,
          showAsArrayList: true,
          useDrawerToUpdate: true,
          additionalDataValues: {
            scope: "projects",
          },
          itemsTable: {
            displayMode: "list",
            allowDisplayModeToggle: true,
            values: [
              { key: { en: "Addon", es: "Complemento" }, value: "addonName" },
              {
                key: { en: "Qty", es: "Cant." },
                value: "quantity",
                className: "sm:justify-center",
              },
              {
                key: { en: "Price", es: "Precio" },
                value: "priceSnapshot",
                className: "sm:justify-center",
              },
              {
                key: { en: "Total", es: "Total" },
                value: "totalPrice",
                className: "sm:justify-center",
              },
              {
                key: { en: "Status", es: "Estado" },
                value: "status",
                type: "badge",
                className: "sm:justify-center",
              },
              {
                key: { en: "Actions", es: "Acciones" },
                value: "actions",
                type: "quickMenu",
                className: "!col-span-2 sm:justify-center",
              },
            ],
          },
        },
        {
          name: "applied_expenses",
          sectionTitle: { en: "assigned Expenses", es: "Gastos asignados" },
          sectionTitleSingular: { en: "Expense", es: "Gasto" },
          relatedValue: "scopeId",
          passedValue: "_id",
          showAtMain: true,
          showAsArrayList: true,
          useDrawerToUpdate: true,
          additionalDataValues: {
            scope: "projects",
          },
          itemsTable: {
            displayMode: "list",
            allowDisplayModeToggle: true,
            values: [
              { key: { en: "Expense", es: "Gasto" }, value: "expenseTitle" },
              {
                key: { en: "Category", es: "Categoría" },
                value: "category",
                className: "sm:justify-center",
              },
              {
                key: { en: "Amount", es: "Monto" },
                value: "amountSnapshot",
                className: "sm:justify-center",
              },
              {
                key: { en: "Qty", es: "Cant." },
                value: "quantity",
                className: "sm:justify-center",
              },
              {
                key: { en: "Total", es: "Total" },
                value: "totalAmount",
                className: "sm:justify-center",
              },
              {
                key: { en: "Status", es: "Estado" },
                value: "status",
                type: "badge",
                className: "sm:justify-center",
              },
              {
                key: { en: "Actions", es: "Acciones" },
                value: "actions",
                type: "quickMenu",
                className: "!col-span-2 sm:justify-center",
              },
            ],
          },
        },
        {
          name: "applied_deliverables",
          sectionTitle: { en: "Deliverables", es: "Entregables" },
          sectionTitleSingular: { en: "Deliverable", es: "Entregable" },
          relatedValue: "scopeId",
          passedValue: "_id",
          showAtMain: true,
          showAsArrayList: true,
          useDrawerToUpdate: true,
          additionalDataValues: {
            scope: "projects",
          },
          itemsTable: {
            displayMode: "list",
            allowDisplayModeToggle: true,
            groupBy: "status",
            groupOrder: [
              "draft",
              "in_progress",
              "sent",
              "revision",
              "approved",
            ],
            allowGroupToggle: true,
            values: [
              { key: { en: "Deliverable", es: "Entregable" }, value: "deliverableName" },
              {
                key: { en: "Version", es: "Versión" },
                value: "currentVersion",
                prefix: "V",
                className: "sm:justify-center",
              },
              {
                key: { en: "Status", es: "Estado" },
                value: "status",
                type: "badge",
                className: "sm:justify-center",
              },
              {
                key: { en: "Sent On", es: "Enviado el" },
                value: "appliedAt",
                type: "date",
                className: "sm:justify-center",
              },
              {
                key: { en: "Actions", es: "Acciones" },
                value: "actions",
                type: "quickMenu",
                className: "!col-span-2 sm:justify-center",
              },
            ],
          },
        },
        {
          name: "memberships",
          label: { en: "Users Access", es: "Acceso de Usuarios" },
          showAtMainTop: true,
          relatedValue: "scopeId",
          passedValue: "_id",
          showListInput: true,
          useInlineForm: true,
          allowAddNew: true,
          additionalDataValues: {
            scope: "projects",
          },
          itemsTable: {
            values: [
              {
                key: { en: "User", es: "Usuario" },
                value: "userDisplay.name",
              },
              {
                key: { en: "Email", es: "Email" },
                value: "userDisplay.email",
              },
              {
                key: { en: "role", es: "rol" },
                value: "role",
              },
            ],
          },
          customActions: [
            {
              icon: "FaUserMinus",
              color: "red",
              actionType: "delete",
              confirmModal: {
                active: true,
                titleText: { en: "Remove this user?", es: "¿Eliminar este usuario?" },
                bodyText: {
                  en: "This will remove the user access to this project, are you sure?",
                  es: "Esto eliminará el acceso del usuario a este proyecto, ¿está seguro?",
                },
                confirmText: { en: "Remove", es: "Eliminar" },
                closeText: { en: "Cancel", es: "Cancelar" },
              },
            },
          ],
        },
        {
          name: "fileSystem",
          label: { en: "Project Files", es: "Archivos del Proyecto" },
          showAtMain: true,
          customComponent: "FileListDisplay",
          relatedValue: "parentItemId",
          passedValue: "_id",
          rootName: "projects",
          aditionalDataForFetching: {
            parentCategory: "projects",
          },
          allowUpload: true,
          allowDelete: true,
        },
        {
          name: "comments",
          label: { en: "Comments", es: "Comentarios" },
          showAtMain: true,
          customComponent: "CommentList",
          relatedValue: "scopeId",
          passedValue: "_id",
          componentProps: {
            parentScope: "projects",
          },
        },
      ],
      values: [
        {
          name: "title",
          label: { en: "Title", es: "Título" },
          placeholder: { en: "Enter your title here", es: "Ingrese su título aquí" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "stage",
          label: { en: "stage", es: "etapa" },
          type: "select",
          validation: "text",
          options: [
            { value: "lead", name: { en: "lead", es: "prospecto" } },
            { value: "booked", name: { en: "booked", es: "reservado" } },
            { value: "planing", name: { en: "planing", es: "planificación" } },
            { value: "production", name: { en: "production", es: "producción" } },
            { value: "revision", name: { en: "revision", es: "revisión" } },
            { value: "delivered", name: { en: "delivered", es: "entregado" } },
            { value: "archived", name: { en: "archived", es: "archivado" } },
          ],
        },
        {
          name: "priority",
          label: { en: "priority", es: "prioridad" },
          type: "select",
          defaultValue: "normal",
          validation: "text",
          options: [
            { value: "low", name: { en: "low", es: "baja" } },
            { value: "normal", name: { en: "normal", es: "normal" } },
            { value: "high", name: { en: "high", es: "alta" } },
            { value: "urgent", name: { en: "urgent", es: "urgente" } },
          ],
        },
        {
          name: "status",
          label: { en: "status", es: "estado" },
          type: "select",
          defaultValue: "active",
          validation: "text",
          options: [
            { value: "active", name: { en: "active", es: "activo" } },
            { value: "on_hold", name: { en: "on hold", es: "en espera" } },
            { value: "cancelled", name: { en: "cancelled", es: "cancelado" } },
            { value: "completed", name: { en: "completed", es: "completado" } },
          ],
        },
        {
          name: "client",
          label: { en: "customer", es: "cliente" },
          type: "searchableSelect",
          validation: "textAllowEmptyString",
          keyToUseAsValue: "_id",
          useDrawerToUpdate: true,
          keyToDisplay: "email",
          optionsFilter: {
            key: "roles",
            value: "customer",
          },
          options: "contacts",
          allowAddNew: true,
        },
        {
          name: "documentReferences.contract",
          label: { en: "Contract", es: "Contrato" },
          type: "file",
          validation: "fileObject",
          rootName: "projects",
          parentId: "_id", // Will use project's _id
          documentFolder: "contract",
          tenantId: "tenantId", // Will use project's tenantId
          allowedTypes: ["application/pdf"],
          required: false,
          enablePdfExtraction: true, // Enable PDF data extraction button
        },
      ],
    },
  },

  // Visibility configuration for videography projects
  visibility: {
    rules: {
      private: {
        allowedRoles: ["powerAdmin"],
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
      client_review: {
        allowedRoles: ["owner", "admin"],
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
      "production_team",
      "client_review",
    ],
    defaultVisibility: "private",
  } as VisibilityConfig,
  accessMirroring: {
    enabled: true,
    targets: [
      {
        category: "weddings",
        strategy: "indirect", // Find weddings where wedding.scopeId = project._id
        matchField: "scopeId", // The field in weddings to match
      },
    ],
  } as AccessMirroringConfig,

  // PDF Extraction Configuration
  pdfExtraction: {
    fieldName: "documentReferences.contract",
    patterns: [
      {
        label: "Partner 1 Name",
        pattern: /Name of Partner 1\*[\s\n]*([^\n]+)/i,
        targetField: "couple.partnerA",
        relatedCategory: "weddings",
        relatedField: "couple.partnerA",
        transform: "trim",
      },
      {
        label: "Partner 2 Name",
        pattern: /Name of Partner 2\*[\s\n]*([^\n]+)/i,
        targetField: "couple.partnerB",
        relatedCategory: "weddings",
        relatedField: "couple.partnerB",
        transform: "trim",
      },
      /*{
                label: "Event Date",
                pattern:
                    /Date of wedding (List every day in cases of multiple day weddings)\*[\s\n]*([^\n]+)/i,
                targetField: "eventDate",
                relatedCategory: "weddings",
                relatedField: "eventDate",
                transform: "parseDate",
            },
            {
                label: "Location",
                pattern:
                    /Reception Location (please use name of the venue and exact address)\*[\s\n]*([^\n]+)/i,
                targetField: "venue.name",
                relatedCategory: "weddings",
                relatedField: "venue.name",
                transform: "trim",
            },
            {
                label: "Venue Address",
                pattern: /Venue Address:\s*([^\n]+)/i,
                targetField: "venue.address",
                relatedCategory: "weddings",
                relatedField: "venue.address",
                transform: "trim",
            },
            {
                label: "Total Amount",
                pattern: /Total Amount:\s*\$?([\d,]+\.?\d*)/,
                targetField: "totalPrice",
                relatedCategory: "weddings",
                relatedField: "agreedPrice",
                transform: "parseNumber",
            },*/
    ],
  },

  // Hooks that run ONLY after PDF extraction (not on regular updates)
  afterPdfExtraction: [
    {
      type: "updateItem",
      category: "projects",
      itemId: "_id",
      insertedItemValues: {
        title:
          "{extractedData.relatedItems.weddings.couple.partnerA} & {extractedData.relatedItems.weddings.couple.partnerB}",
      },
    },
    {
      type: "updateItem",
      category: "weddings",
      filter: { scopeId: "_id" },
      insertedItemValues: {
        "couple.partnerA":
          "extractedData.relatedItems.weddings.couple.partnerA",
        "couple.partnerB":
          "extractedData.relatedItems.weddings.couple.partnerB",
      },
    },
  ],
};

export default videography_projects;
