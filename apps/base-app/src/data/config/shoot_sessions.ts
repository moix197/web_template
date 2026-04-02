import { FaCalendarDay } from "@react-icons/all-files/fa/FaCalendarDay";
import { VisibilityConfig } from "@moix197/helpers/src/visibilitySystem";
import { AccessMirroringConfig } from "@moix197/helpers/src/accessMirroring";

const shoot_sessions = {
  data: {
    name: "shoot_sessions",
    model: "shoot_sessions",
    singularName: "Shoot Session",
    pluralName: "Shoot Sessions",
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
      { key: "Label", value: "label" },
      { key: "Kind", value: "kind", className: "sm:justify-center" },
      {
        key: "Date",
        value: "date",
        type: "date",
        className: "sm:justify-center",
      },
      {
        key: "Hours",
        value: "totalHours",
        className: "sm:justify-center",
      },
      {
        key: "Stops",
        value: "stops.length",
        className: "sm:justify-center",
      },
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
          label: "Parent",
          type: "hidden",
          validation: "textAllowEmptyString",
        },
        {
          name: "label",
          label: "Day Label",
          type: "text",
          validation: "textAllowEmptyString",
          placeholder: "e.g., Wedding Day, Rehearsal Dinner",
        },
        {
          name: "kind",
          label: "Day Kind",
          type: "select",
          validation: "text",
          defaultValue: "full",
          options: [
            { name: "Full Wedding", value: "full" },
            { name: "Rehearsal", value: "rehearsal" },
            { name: "Preparation", value: "prep" },
            { name: "Photoshoot", value: "photoshoot" },
            { name: "Ceremony", value: "ceremony" },
            { name: "Reception", value: "reception" },
            { name: "Party", value: "party" },
            { name: "Other", value: "other" },
          ],
        },
        {
          name: "notes",
          label: "Notes",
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
          label: "Session Files",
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
          sectionTitle: "Timeline Stops",
          sectionTitleSingular: "Stop",
          useDrawerToUpdate: true,
          itemsTable: {
            displayMode: "list",
            allowDisplayModeToggle: true,
            values: [
              { key: "Kind", value: "kind" },
              {
                key: "Location",
                value: "location.name",
                className: "sm:justify-center",
              },
              {
                key: "Start",
                value: "startAt",
                type: "date",
                className: "sm:justify-center",
              },
              {
                key: "Hours",
                value: "hours",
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
          values: [
            {
              name: "kind",
              label: "Stop Kind",
              type: "select",
              validation: "text",
              defaultValue: "other",
              options: [
                { name: "Getting Ready", value: "getting_ready" },
                { name: "Ceremony", value: "ceremony" },
                { name: "Reception", value: "reception" },
                { name: "Party", value: "party" },
                { name: "Photoshoot", value: "photoshoot" },
                { name: "Preparation", value: "prep" },
                { name: "Other", value: "other" },
              ],
            },
            {
              name: "startAt",
              label: "Start Date/Time",
              type: "date",
              includeTime: true,
              validation: "date",
            },
            {
              name: "endAt",
              label: "End Date/Time",
              type: "date",
              includeTime: true,
              validation: "date",
            },
            {
              name: "hours",
              label: "Duration (hours)",
              type: "number",
              validation: "number",
              placeholder: "e.g., 2.5",
            },
            {
              name: "location.name",
              label: "Location Name",
              type: "text",
              validation: "textAllowEmptyString",
              placeholder: "e.g., Big Mountain Venue",
            },
            {
              name: "location.address",
              label: "Location Address",
              type: "text",
              validation: "textAllowEmptyString",
              placeholder: "e.g., 1255 Big Road Avenue",
            },
            {
              name: "location.room",
              label: "Room",
              type: "text",
              validation: "textAllowEmptyString",
              placeholder: "e.g., Ballroom A",
            },
            {
              name: "notes",
              label: "Notes",
              type: "textarea",
              validation: "textAllowEmptyString",
            },
          ],
        },
      ],
      values: [
        {
          name: "label",
          label: "Day Label",
          type: "text",
          validation: "textAllowEmptyString",
          placeholder: "e.g., Wedding Day, Rehearsal Dinner",
        },
        {
          name: "kind",
          label: "Day Kind",
          type: "select",
          validation: "text",
          options: [
            { name: "Full Wedding", value: "full" },
            { name: "Rehearsal", value: "rehearsal" },
            { name: "Preparation", value: "prep" },
            { name: "Photoshoot", value: "photoshoot" },
            { name: "Ceremony", value: "ceremony" },
            { name: "Reception", value: "reception" },
            { name: "Party", value: "party" },
            { name: "Other", value: "other" },
          ],
        },
        {
          name: "date",
          label: "Date",
          type: "date",
          dateView: "full",
          validation: "date",
          placeholder: "Calendar date for this session",
        },
        {
          name: "status",
          label: "Status",
          type: "select",
          validation: "text",
          options: [
            { name: "Pending", value: "pending" },
            { name: "Scheduled", value: "scheduled" },
            { name: "Completed", value: "completed" },
            { name: "Cancelled", value: "cancelled" },
          ],
        },
        {
          name: "notes",
          label: "Notes",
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
