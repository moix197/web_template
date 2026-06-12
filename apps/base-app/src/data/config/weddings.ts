import { FaRing } from "@react-icons/all-files/fa/FaRing";
import { VisibilityConfig } from "@moix197/helpers/src/visibilitySystem";
import { AccessMirroringConfig } from "@moix197/helpers/src/accessMirroring";

const weddings = {
  data: {
    name: "weddings",
    model: "weddings",
    singularName: { en: "Wedding", es: "Boda" },
    pluralName: { en: "Weddings", es: "Bodas" },
    icon: FaRing,
    scope: "all",
    hideFromNav: true,
    navParent: "video_projects", // Nest under Video Projects
    navOrder: 2, // Second child under parent
  },
  preventNewItemFromCategoryPage: true,
  commandPaletteConfig: {
    // Optional: Parent Relationship
    enabled: true, // Enable/disable (default: true)
    showParent: true, // Show parent item (default: true)
    showSiblings: true, // Show sibling items (default: true)
    maxSiblings: 5, // Limit siblings (default: 5)
    parentRelationship: {
      category: "projects", // Dynamic parent category from scope field
      foreignKey: "scopeId", // Field in task that links to parent
      parentKey: "_id", // Field in parent to match (default: "_id")
    },
  },
  views: {
    enabled: true,
  },
  itemsTable: {
    values: [
      { key: "title", label: { en: "Title", es: "Título" }, value: "title" },
      { key: "event date", label: { en: "Event Date", es: "Fecha del Evento" }, value: "eventDate", type: "date" },
      { key: "coverage hours", label: { en: "Coverage Hours", es: "Horas de Cobertura" }, value: "coverageHours" },
      { key: "city", label: { en: "City", es: "Ciudad" }, value: "city" },
      {
        key: "Actions",
        label: { en: "Actions", es: "Acciones" },
        value: "actions",
        type: "quickMenu",
        className: "!col-span-2 sm:justify-center",
      },
    ],
  },
  filters: {
    upcoming: {
      dateField: "eventDate",
    },
  },
  beforeNew: [
    {
      type: "addValue",
      staticValues: {
        scope: "projects",
      },
      userValues: {
        tenantId: "userTenant.tenantId",
      },
      fromDbValues: [
        {
          name: "projects",
          dynamicData: [
            {
              key: "_id",
              value: "scopeId",
            },
          ],
          valuesToUse: [
            {
              key: "projectTitle",
              value: "title",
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
        rel: "has_data",
        "from.kind": "projects",
        "to.kind": "weddings",
      },
      insertedItemValues: {
        "from.id": "scopeId", // Project ID
        "to.id": "_id", // Wedding ID
      },
      userValues: {
        tenantId: "userTenant.tenantId",
      },
    },
  ],
  forms: {
    read: {
      values: [
        { name: "scope" },
        { name: "scopeId" },
        { name: "eventDate" },
        { name: "timezone" },
        { name: "coverageHours" },
        { name: "couple" },
        { name: "contacts" },
        { name: "city" },
        { name: "timeline" },
        { name: "shotList" },
        { name: "vendors" },
        { name: "notes" },
        { name: "tenantId" },
        { name: "documentReferences" },
        { name: "seqId" },
      ],
    },
    create: {
      values: [
        {
          name: "scope",
          type: "hidden",
          defaultValue: "projects",
          validation: "text",
        },
        {
          name: "scopeId",
          label: { en: "Project", es: "Proyecto" },
          type: "searchableSelect",
          validation: "text",
          keyToUseAsValue: "_id",
          keyToDisplay: "title",
          options: "projects",
          required: true,
        },
        {
          name: "eventDate",
          label: { en: "Event Date", es: "Fecha del Evento" },
          type: "date",
          dateView: "full",
          includeTime: true,
          validation: "date",
          placeholder: { en: "Main wedding date", es: "Fecha principal de la boda" },
          required: true,
        },
        {
          name: "city",
          label: { en: "City", es: "Ciudad" },
          type: "text",
          validation: "textAllowEmptyString",
          placeholder: { en: "e.g., Houston", es: "ej., Houston" },
        },
        {
          name: "couple.partnerA",
          label: { en: "First Partner", es: "Primer Cónyuge" },
          type: "text",
          validation: "textAllowEmptyString",
          placeholder: { en: "e.g., John Smith", es: "ej., Juan Pérez" },
        },
        {
          name: "couple.partnerB",
          label: { en: "Second Partner", es: "Segundo Cónyuge" },
          type: "text",
          validation: "textAllowEmptyString",
          placeholder: { en: "e.g., Jane Smith", es: "ej., Ana Pérez" },
        },
        {
          name: "coverageHours",
          label: { en: "Coverage Hours", es: "Horas de Cobertura" },
          type: "number",
          validation: "price",
          placeholder: { en: "Total hours of coverage", es: "Total de horas de cobertura" },
        },
        {
          name: "notes",
          label: { en: "Notes", es: "Notas" },
          type: "textarea",
          validation: "textAllowEmptyString",
          placeholder: { en: "General wedding notes and details...", es: "Notas y detalles generales de la boda..." },
        },
      ],
    },
    update: {
      /*beforeUpdate: [
                {
                    type: "addValue",
                    triggerFields: ["projectId"],
                    fromDbValues: [
                        {
                            name: "projects",
                            dynamicData: [
                                {
                                    key: "_id",
                                    value: "projectId",
                                },
                            ],
                            valuesToUse: [
                                {
                                    key: "projectTitle",
                                    value: "title",
                                },
                            ],
                        },
                    ],
                },
            ],*/
      afterUpdate: [
        // Broadcast refetch when visibility changes
        // TODO: Optimize to use role-based websocket rooms (Option 3) to only broadcast to affected users
        //       Currently broadcasts to entire tenant room (simple but less efficient for large tenants)
        {
          type: "broadcastRefetch",
          category: "weddings",
          triggerFields: ["visibility"],
        },
        {
          type: "updateItem",
          category: "projects",
          triggerFields: ["eventDate"],
          filter: { _id: "scopeId" },
          insertedItemValues: {
            eventDate: "eventDate",
          },
        },
      ],
      related: [
        {
          name: "memberships",
          label: { en: "Users Access", es: "Acceso de Usuarios" },
          showAtMainTop: true,
          relatedValue: "scopeId",
          passedValue: "_id",
          showListInput: true,
          useInlineForm: true,
          allowAddNew: true,
          hideWhenNestedRelated: true,
          additionalDataValues: {
            scope: "weddings",
          },
          itemsTable: {
            values: [
              {
                key: "User",
                label: { en: "User", es: "Usuario" },
                value: "userDisplay.name",
              },
              {
                key: "Email",
                label: { en: "Email", es: "Correo" },
                value: "userDisplay.email",
              },
              {
                key: "role",
                label: { en: "Role", es: "Rol" },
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
                  es: "Esto eliminará el acceso del usuario a este proyecto, ¿estás seguro?",
                },
                confirmText: { en: "Remove", es: "Eliminar" },
                closeText: { en: "Cancel", es: "Cancelar" },
              },
            },
          ],
        },
        {
          name: "fileSystem",
          label: { en: "Wedding Files", es: "Archivos de la Boda" },
          showAtMain: true,
          customComponent: "FileListDisplay",
          relatedValue: "parentItemId",
          passedValue: "_id",
          rootName: "weddings",
          aditionalDataForFetching: {
            parentCategory: "weddings",
          },
          allowUpload: true,
          allowDelete: true,
        },
      ],
      values: [
        {
          name: "city",
          label: { en: "City", es: "Ciudad" },
          type: "text",
          validation: "textAllowEmptyString",
          placeholder: { en: "e.g., Houston", es: "ej., Houston" },
        },
        {
          name: "couple.partnerA",
          label: { en: "First Partner", es: "Primer Cónyuge" },
          type: "text",
          validation: "textAllowEmptyString",
          placeholder: { en: "e.g., John Smith", es: "ej., Juan Pérez" },
        },
        {
          name: "couple.partnerB",
          label: { en: "Second Partner", es: "Segundo Cónyuge" },
          type: "text",
          validation: "textAllowEmptyString",
          placeholder: { en: "e.g., Jane Smith", es: "ej., Ana Pérez" },
        },
        {
          name: "coverageHours",
          label: { en: "Coverage Hours", es: "Horas de Cobertura" },
          type: "number",
          validation: "number",
          placeholder: { en: "Total hours of coverage", es: "Total de horas de cobertura" },
        },
        {
          name: "documentReferences.timeline",
          label: { en: "Timeline", es: "Cronograma" },
          type: "file",
          validation: "fileObject",
          rootName: "weddings",
          parentId: "_id",
          documentFolder: "timeline",
          tenantId: "tenantId",
          allowedTypes: ["application/pdf", "image/png", "image/jpeg"],
          required: false,
        },
        {
          name: "eventDate",
          label: { en: "Event Date", es: "Fecha del Evento" },
          type: "date",
          dateView: "full",
          includeTime: true,
          validation: "date",
          placeholder: { en: "Main wedding date", es: "Fecha principal de la boda" },
        },
        {
          name: "notes",
          label: { en: "Notes", es: "Notas" },
          type: "textarea",
          validation: "textAllowEmptyString",
          placeholder: { en: "General wedding notes and details...", es: "Notas y detalles generales de la boda..." },
        },
      ],
    },
  },
  // Visibility configuration for wedding industry
  visibility: {
    rules: {
      private: {
        allowedRoles: ["power_admin"],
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
      client_only: {
        allowedRoles: ["owner", "admin"],
        allowCreator: true,
        allowOwner: true,
        allowAssignees: false,
        allowTenantOwner: true,
      },
      vendor_access: {
        allowedRoles: ["owner", "admin", "videographer", "editor"],
        allowCreator: true,
        allowOwner: true,
        allowAssignees: true,
        allowTenantOwner: true,
      },
      internal_only: {
        allowedRoles: ["owner", "admin"],
        allowCreator: true,
        allowOwner: false,
        allowAssignees: false,
        allowTenantOwner: true,
      },
    },
    availableOptions: [
      "private",
      "public",
      "client_only",
      "vendor_access",
      "internal_only",
    ],
    defaultVisibility: "private",
  } as VisibilityConfig,

  // Access mirroring configuration - mirrors wedding memberships to parent projects
  accessMirroring: {
    enabled: true,
    targets: [
      {
        category: "projects", // Mirror wedding access to projects
        relationField: "scopeId", // wedding.scopeId → projects._id
        strategy: "direct",
      },
    ],
  } as AccessMirroringConfig,
};

export default weddings;
