import { FaCalendarDay } from "@react-icons/all-files/fa/FaCalendarDay";
import { VisibilityConfig } from "@moix197/helpers/src/visibilitySystem";
import { AccessMirroringConfig } from "@moix197/helpers/src/accessMirroring";

const shoot_sessions = {
  data: {
    name: "shoot_sessions",
    model: "shoot_sessions",
    singularName: { en: "Shoot Session", es: "Sesión de Grabación" },
    pluralName: { en: "Shoot Sessions", es: "Sesiones de Grabación" },
    icon: FaCalendarDay,
    scope: "all",
    hideFromNav: true,
    navParent: "video_projects",
    navOrder: 3,
  },
  preventNewItemFromCategoryPage: true,
  views: {
    enabled: true,
  },
  itemsTable: {
    values: [
      { key: "Label", label: { en: "Label", es: "Etiqueta" }, value: "label" },
      { key: "Kind", label: { en: "Kind", es: "Tipo" }, value: "kind", className: "sm:justify-center" },
      {
        key: "Date",
        label: { en: "Date", es: "Fecha" },
        value: "date",
        type: "date",
        className: "sm:justify-center",
      },
      {
        key: "Hours",
        label: { en: "Hours", es: "Horas" },
        value: "totalHours",
        className: "sm:justify-center",
      },
      {
        key: "Stops",
        label: { en: "Stops", es: "Paradas" },
        value: "stops.length",
        className: "sm:justify-center",
      },
      {
        key: "Status",
        label: { en: "Status", es: "Estado" },
        value: "status",
        type: "badge",
        className: "sm:justify-center",
      },
      {
        key: "Actions",
        label: { en: "Actions", es: "Acciones" },
        value: "actions",
        type: "quickMenu",
        className: "!col-span-2 sm:justify-center",
      },
    ],
  },
  beforeNew: [
    {
      type: "addValue",
      userValues: {
        tenantId: "userTenant.tenantId._id",
      },
      staticValues: {
        status: "pending",
      },
      fromDbValues: [
        {
          name: "projects",
          dynamicData: [{ key: "_id", value: "scopeId" }],
          valuesToUse: [
            { key: "date", value: "eventDate" },
            { key: "projectTitle", value: "title" },
          ],
        },
      ],
    },
  ],
  afterNew: [
    // Auto-create linked filming task
    {
      type: "newItem",
      category: "wedding_videography_tasks",
      modelKey: "tasks",
      triggerAfterHooks: true,
      staticValues: {
        scope: "projects",
        kind: "filming",
        status: "todo",
        priority: "normal",
        visibility: "private",
      },
      insertedItemValues: {
        scopeId: "scopeId",
        "meta.shootSessionId": "_id",
        "event.startAt": "startAt",
        "event.endAt": "endAt",
        title: "{projectTitle} - {label} - shoot session",
        dueAt: "date",
      },
      userValues: {
        tenantId: "userTenant.tenantId._id",
      },
    },
    // Create relationship shoot_session -> project
    {
      type: "newItem",
      category: "relationships",
      staticValues: {
        rel: "child_of",
        "from.kind": "shoot_sessions",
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
        "from.kind": "shoot_sessions",
      },
    },
    {
      type: "deleteItem",
      category: "relationships",
      filter: {
        "to.id": "_id",
        "to.kind": "shoot_sessions",
      },
    },
  ],
  forms: {
    read: {
      values: [
        { name: "scope" },
        { name: "scopeId" },
        { name: "label" },
        { name: "kind" },
        { name: "status" },
        { name: "date" },
        { name: "startAt" },
        { name: "endAt" },
        { name: "totalHours" },
        { name: "stops" },
        { name: "notes" },
        { name: "tenantId" },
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
          label: { en: "Parent", es: "Padre" },
          type: "hidden",
          validation: "textAllowEmptyString",
        },
        {
          name: "label",
          label: { en: "Day Label", es: "Etiqueta del Día" },
          type: "text",
          validation: "textAllowEmptyString",
          placeholder: { en: "e.g., Wedding Day, Rehearsal Dinner", es: "ej., Día de la Boda, Cena de Ensayo" },
        },
        {
          name: "kind",
          label: { en: "Day Kind", es: "Tipo de Día" },
          type: "select",
          validation: "text",
          defaultValue: "full",
          options: [
            { name: { en: "Full Wedding", es: "Boda Completa" }, value: "full" },
            { name: { en: "Rehearsal", es: "Ensayo" }, value: "rehearsal" },
            { name: { en: "Preparation", es: "Preparación" }, value: "prep" },
            { name: { en: "Photoshoot", es: "Sesión Fotográfica" }, value: "photoshoot" },
            { name: { en: "Ceremony", es: "Ceremonia" }, value: "ceremony" },
            { name: { en: "Reception", es: "Recepción" }, value: "reception" },
            { name: { en: "Party", es: "Fiesta" }, value: "party" },
            { name: { en: "Other", es: "Otro" }, value: "other" },
          ],
        },
        {
          name: "notes",
          label: { en: "Notes", es: "Notas" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
      ],
    },
    update: {
      afterUpdate: [
        // Resolve linked task _id from meta.shootSessionId
        {
          type: "addValue",
          triggerFields: ["startAt", "endAt", "stops", "kind", "status", "date"],
          fromDbValues: [
            {
              name: "tasks",
              dynamicData: [
                { key: "meta.shootSessionId", value: "_id" },
              ],
              skipNotFound: true,
              valuesToUse: [
                { key: "linkedTaskId", value: "_id" },
              ],
            },
          ],
        },
        // Mirror computed times to linked task
        {
          type: "updateItem",
          category: "tasks",
          triggerFields: ["startAt", "endAt", "stops", "kind", "status", "date"],
          condition: { path: "linkedTaskId", exists: true },
          filter: { _id: "linkedTaskId" },
          insertedItemValues: {
            "event.startAt": "startAt",
            "event.endAt": "endAt",
            dueAt: "date",
          },
        },
        {
          type: "broadcastRefetch",
          category: "shoot_sessions",
          triggerFields: ["visibility"],
        },
      ],
      related: [
        {
          name: "fileSystem",
          label: { en: "Session Files", es: "Archivos de la Sesión" },
          showAtMain: true,
          customComponent: "FileListDisplay",
          relatedValue: "parentItemId",
          passedValue: "_id",
          rootName: "shoot_sessions",
          aditionalDataForFetching: {
            parentCategory: "shoot_sessions",
          },
          allowUpload: true,
          allowDelete: true,
        },
      ],
      fieldList: [
        {
          name: "stops",
          sectionTitle: { en: "Timeline Stops", es: "Paradas de la Línea de Tiempo" },
          sectionTitleSingular: { en: "Stop", es: "Parada" },
          useDrawerToUpdate: true,
          itemsTable: {
            displayMode: "timeline",
            allowDisplayModeToggle: true,
            values: [
              { key: "Location", label: { en: "Location", es: "Ubicación" }, value: "location.name" },
              { key: "Kind", label: { en: "Kind", es: "Tipo" }, value: "kind", type: "badge" },
              { key: "Start", label: { en: "Start", es: "Inicio" }, value: "startAt", type: "date" },
              { key: "End", label: { en: "End", es: "Fin" }, value: "endAt", type: "date" },
              { key: "Hours", value: "hours", label: { en: "Hours", es: "Horas" } },
              {
                key: "Actions",
                label: { en: "Actions", es: "Acciones" },
                value: "actions",
                type: "quickMenu",
                className: "!col-span-2 sm:justify-center",
              },
            ],
          },
          values: [
            {
              name: "kind",
              label: { en: "Stop Kind", es: "Tipo de Parada" },
              type: "select",
              validation: "text",
              defaultValue: "other",
              options: [
                { name: { en: "Getting Ready", es: "Preparativos" }, value: "getting_ready" },
                { name: { en: "Ceremony", es: "Ceremonia" }, value: "ceremony" },
                { name: { en: "Reception", es: "Recepción" }, value: "reception" },
                { name: { en: "Party", es: "Fiesta" }, value: "party" },
                { name: { en: "Photoshoot", es: "Sesión Fotográfica" }, value: "photoshoot" },
                { name: { en: "Preparation", es: "Preparación" }, value: "prep" },
                { name: { en: "Other", es: "Otro" }, value: "other" },
              ],
            },
            {
              name: "startAt",
              label: { en: "Start Date/Time", es: "Fecha/Hora de Inicio" },
              type: "date",
              includeTime: true,
              validation: "date",
            },
            {
              name: "endAt",
              label: { en: "End Date/Time", es: "Fecha/Hora de Fin" },
              type: "date",
              includeTime: true,
              validation: "date",
            },
            {
              name: "hours",
              label: { en: "Duration (hours)", es: "Duración (horas)" },
              type: "number",
              validation: "number",
              placeholder: { en: "e.g., 2.5", es: "ej., 2.5" },
            },
            {
              name: "location.name",
              label: { en: "Location Name", es: "Nombre de la Ubicación" },
              type: "text",
              validation: "textAllowEmptyString",
              placeholder: { en: "e.g., Big Mountain Venue", es: "ej., Salón Big Mountain" },
            },
            {
              name: "location.address",
              label: { en: "Location Address", es: "Dirección de la Ubicación" },
              type: "text",
              validation: "textAllowEmptyString",
              placeholder: { en: "e.g., 1255 Big Road Avenue", es: "ej., Av. Big Road 1255" },
            },
            {
              name: "location.room",
              label: { en: "Room", es: "Salón" },
              type: "text",
              validation: "textAllowEmptyString",
              placeholder: { en: "e.g., Ballroom A", es: "ej., Salón de Baile A" },
            },
            {
              name: "notes",
              label: { en: "Notes", es: "Notas" },
              type: "textarea",
              validation: "textAllowEmptyString",
            },
          ],
        },
      ],
      values: [
        {
          name: "label",
          label: { en: "Day Label", es: "Etiqueta del Día" },
          type: "text",
          validation: "textAllowEmptyString",
          placeholder: { en: "e.g., Wedding Day, Rehearsal Dinner", es: "ej., Día de la Boda, Cena de Ensayo" },
        },
        {
          name: "kind",
          label: { en: "Day Kind", es: "Tipo de Día" },
          type: "select",
          validation: "text",
          options: [
            { name: { en: "Full Wedding", es: "Boda Completa" }, value: "full" },
            { name: { en: "Rehearsal", es: "Ensayo" }, value: "rehearsal" },
            { name: { en: "Preparation", es: "Preparación" }, value: "prep" },
            { name: { en: "Photoshoot", es: "Sesión Fotográfica" }, value: "photoshoot" },
            { name: { en: "Ceremony", es: "Ceremonia" }, value: "ceremony" },
            { name: { en: "Reception", es: "Recepción" }, value: "reception" },
            { name: { en: "Party", es: "Fiesta" }, value: "party" },
            { name: { en: "Other", es: "Otro" }, value: "other" },
          ],
        },
        {
          name: "date",
          label: { en: "Date", es: "Fecha" },
          type: "date",
          dateView: "full",
          validation: "date",
          placeholder: { en: "Calendar date for this session", es: "Fecha del calendario para esta sesión" },
        },
        {
          name: "status",
          label: { en: "Status", es: "Estado" },
          type: "select",
          validation: "text",
          options: [
            { name: { en: "Pending", es: "Pendiente" }, value: "pending" },
            { name: { en: "Scheduled", es: "Programada" }, value: "scheduled" },
            { name: { en: "Completed", es: "Completada" }, value: "completed" },
            { name: { en: "Cancelled", es: "Cancelada" }, value: "cancelled" },
          ],
        },
        {
          name: "notes",
          label: { en: "Notes", es: "Notas" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
      ],
    },
  },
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
      vendor_access: {
        allowedRoles: ["owner", "admin", "videographer", "editor"],
        allowCreator: true,
        allowOwner: true,
        allowAssignees: true,
        allowTenantOwner: true,
      },
    },
    availableOptions: ["private", "public", "vendor_access"],
    defaultVisibility: "private",
  } as VisibilityConfig,
  accessMirroring: {
    enabled: true,
    targets: [
      {
        category: "projects",
        relationField: "scopeId",
        strategy: "direct",
      },
    ],
  } as AccessMirroringConfig,
};

export default shoot_sessions;
