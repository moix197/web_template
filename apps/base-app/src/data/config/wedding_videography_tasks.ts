import { FaTasks } from "@react-icons/all-files/fa/FaTasks";
import { FaHandPaper } from "@react-icons/all-files/fa/FaHandPaper";
import { VisibilityConfig } from "@moix197/helpers/src/visibilitySystem";
import { AccessMirroringConfig } from "@moix197/helpers/src/accessMirroring";

const wedding_videography_tasks = {
  data: {
    name: "wedding_videography_tasks",
    model: "tasks",
    singularName: { en: "Video Task", es: "Tarea de Video" },
    pluralName: { en: "Video Tasks", es: "Tareas de Video" },
    icon: FaTasks,
    scope: "all", // Tenant-wide: all users see all tasks
    //navParent: "video_projects", // Nest under Video Projects
    navOrder: 3, // First child under parent
  },
  preventNewItemFromCategoryPage: true,
  // Post-creation behavior: Stay on page for batch task creation
  postCreationBehavior: {
    action: "redirect",
    delay: 5000,
    showToast: true,
    clearForm: true,
  },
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

  // Enable assigned view toggle
  views: {
    enabled: true,
  },

  // Require membership to update - users can see tasks via visibility rules
  // but need membership to edit any fields
  requireMembershipToUpdate: true,
  itemsTable: {
    pageSize: 10,
    values: [
      { key: "title", label: { en: "Title", es: "Título" }, value: "title" },
      {
        label: { en: "Date", es: "Fecha" },
        key: "dueAt",
        value: "dueAt",
        type: "date",
        className: "sm:justify-center",
      },
      {
        key: "type",
        label: { en: "Type", es: "Tipo" },
        value: "kind",
        className: "sm:justify-center",
      },
      {
        key: "subtype",
        label: { en: "Subtype", es: "Subtipo" },
        value: "subkind",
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
        className: "!col-span-2 sm:justify-center",
      },
    ],
    customActions: [
      {
        label: { en: "Show Interest", es: "Mostrar Interés" },
        title: { en: "Express interest in working on this task", es: "Expresa interés en trabajar en esta tarea" },
        popoverText: { en: "Show interest", es: "Mostrar interés" },
        icon: FaHandPaper,
        hookType: "showInterest",
        targetCategory: "interests",
        confirmModal: {
          active: true,
          titleText: { en: "Show your interest in this task?", es: "¿Mostrar tu interés en esta tarea?" },
          confirmText: { en: "Yes, I'm interested", es: "Sí, estoy interesado" },
          closeText: { en: "Cancel", es: "Cancelar" },
        },
        // Disable condition: check if user already has an interest or membership for this task
        // Note: Backend filters by current user automatically via visibility rules
        disableCondition: [
          {
            type: "existsInCategory",
            category: "interests",
            matchFields: {
              scope: "tasks",
              scopeId: "_id", // Current task's _id
            },
          },
          {
            type: "existsInCategory",
            category: "memberships",
            matchFields: {
              scope: "tasks",
              scopeId: "_id", // Current task's _id
            },
          },
        ],
        // State when button is disabled
        disabledState: {
          popoverText: { en: "You've already applied or have access", es: "Ya has aplicado o tienes acceso" },
          label: { en: "Already Applied", es: "Ya Aplicaste" },
        },
      },
    ],
  },

  filters: {
    allowFilterByMember: true,
  },

  beforeNew: [
    //TODO FIX SO THIS CAN BE FIRED FROM THE RELATED CONFIG IN THE PROJECTS CONFIG DOC
    {
      type: "addValue",
      staticValues: {
        scope: "projects",
      },
      userValues: {
        createdBy: "userTenant._id",
        "createdByDisplay.email": "userTenant.display.email",
        "createdByDisplay.name": "userTenant.display.name",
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
            {
              key: "dataId",
              value: "dataId",
            },
            {
              key: "dataModel",
              value: "dataModel",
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
        rel: "child_of",
        "from.kind": "tasks",
      },
      insertedItemValues: {
        "from.id": "_id", // Task ID
        "to.id": "scopeId", // Parent ID
        "to.kind": "scope", // Gets value from task.scope field
      },
      userValues: {
        tenantId: "userTenant.tenantId",
      },
    },
    {
      type: "newItem",
      category: "relationships",
      staticValues: {
        rel: "has_data",
        "from.kind": "tasks",
        "to.kind": "weddings",
      },
      insertedItemValues: {
        "from.id": "_id", // Task's own ID
      },
      userValues: {
        tenantId: "userTenant.tenantId",
      },
      fromDbValues: [
        {
          name: "projects",
          dynamicData: [{ key: "_id", value: "scopeId" }],
          skipNotFound: true,
          valuesToUse: [
            { key: "to.id", value: "dataId" }, // project.data = weddingId
          ],
        },
      ],
    },
    {
      type: "newItem",
      category: "relationships",
      condition: {
        path: "meta.segmentId",
        exists: true, // Only create relationship if task has segmentId
      },
      staticValues: {
        rel: "created_from",
        "from.kind": "tasks",
        "to.kind": "segments",
      },
      insertedItemValues: {
        "from.id": "_id", // Task ID
        "to.id": "meta.segmentId", // Segment ID from custom field
      },
      userValues: {
        tenantId: "userTenant.tenantId",
      },
    },
    {
      type: "sendNotification",
      recipients: {
        type: "relatedMembers",
        relationField: "scopeId",
        scope: "scope",
      },
      notification: {
        title: { en: "New Task Created", es: "Nueva tarea creada" },
        message: { en: "A new task '{title}' was added to the project", es: "Se agregó una nueva tarea '{title}' al proyecto" },
        type: "info",
        priority: "normal",
        linkTo: {
          category: "wedding_videography_tasks",
          itemId: "_id",
        },
      },
    },
    {
      type: "sendEmail",
      recipients: {
        type: "roles",
        roles: ["videographer"],
      },
      email: {
        subject: {
          en: "New Task: {title}",
          es: "Nueva Tarea: {title}",
        },
        body: {
          en: `
                    <h2 style="margin: 0 0 8px 0; color: #111827; font-size: 24px; font-weight: 700;">
                        New Task Available
                    </h2>
                    <p style="margin: 0 0 24px 0; color: #6b7280; font-size: 16px;">
                        A new videography task has been added to your project
                    </p>

                    <div style="background: linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%); border-left: 4px solid #3b82f6; padding: 20px; margin: 24px 0; border-radius: 8px;">
                        <h3 style="margin: 0 0 12px 0; color: #1e40af; font-size: 18px; font-weight: 600;">
                            {title}
                        </h3>
                        <p style="margin: 0; color: #1e3a8a; font-size: 14px; line-height: 1.6;">
                            {description}
                        </p>
                    </div>

                    <table role="presentation" style="width: 100%; margin: 24px 0; border-collapse: collapse;">
                        <tr>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px; width: 35%;">
                                <strong>Project</strong>
                            </td>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                                {projectTitle}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px;">
                                <strong>Task Type</strong>
                            </td>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                                {kind}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px;">
                                <strong>Task Subtype</strong>
                            </td>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                                {subkind}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px;">
                                <strong>Priority</strong>
                            </td>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                                {priority}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 12px 0; color: #6b7280; font-size: 14px;">
                                <strong>Date</strong>
                            </td>
                            <td style="padding: 12px 0; color: #111827; font-size: 14px; font-weight: 500;">
                                {dueAt}
                            </td>
                        </tr>
                    </table>

                    <div style="margin: 32px 0; text-align: center;">
                        <a href="{BASE_URL}/dashboard/{tenantSlug}/wedding_videography_tasks/{_id}"
                           style="display: inline-block; padding: 14px 32px; background-color: #3b82f6; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 16px; box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);">
                            View Task &amp; Show Interest
                        </a>
                    </div>

                    <p style="margin: 24px 0 0 0; color: #6b7280; font-size: 14px; line-height: 1.6;">
                        Click "Show Interest" on the task page to apply. The project owner will review applications and grant access.
                    </p>
                `,
          es: `
                    <h2 style="margin: 0 0 8px 0; color: #111827; font-size: 24px; font-weight: 700;">
                        Nueva Tarea Disponible
                    </h2>
                    <p style="margin: 0 0 24px 0; color: #6b7280; font-size: 16px;">
                        Se ha añadido una nueva tarea de videografía a tu proyecto
                    </p>

                    <div style="background: linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%); border-left: 4px solid #3b82f6; padding: 20px; margin: 24px 0; border-radius: 8px;">
                        <h3 style="margin: 0 0 12px 0; color: #1e40af; font-size: 18px; font-weight: 600;">
                            {title}
                        </h3>
                        <p style="margin: 0; color: #1e3a8a; font-size: 14px; line-height: 1.6;">
                            {description}
                        </p>
                    </div>

                    <table role="presentation" style="width: 100%; margin: 24px 0; border-collapse: collapse;">
                        <tr>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px; width: 35%;">
                                <strong>Proyecto</strong>
                            </td>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                                {projectTitle}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px;">
                                <strong>Tipo de Tarea</strong>
                            </td>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                                {kind}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px;">
                                <strong>Subtipo de Tarea</strong>
                            </td>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                                {subkind}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #6b7280; font-size: 14px;">
                                <strong>Prioridad</strong>
                            </td>
                            <td style="padding: 12px 0; border-bottom: 1px solid #f3f4f6; color: #111827; font-size: 14px; font-weight: 500;">
                                {priority}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding: 12px 0; color: #6b7280; font-size: 14px;">
                                <strong>Fecha Límite</strong>
                            </td>
                            <td style="padding: 12px 0; color: #111827; font-size: 14px; font-weight: 500;">
                                {dueAt}
                            </td>
                        </tr>
                    </table>

                    <div style="margin: 32px 0; text-align: center;">
                        <a href="{BASE_URL}/dashboard/{tenantSlug}/wedding_videography_tasks/{_id}"
                           style="display: inline-block; padding: 14px 32px; background-color: #3b82f6; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 16px; box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);">
                            Ver Tarea y Mostrar Interés
                        </a>
                    </div>

                    <p style="margin: 24px 0 0 0; color: #6b7280; font-size: 14px; line-height: 1.6;">
                        Haz clic en "Mostrar Interés" en la página de la tarea para postularte. El propietario del proyecto revisará las postulaciones y concederá el acceso.
                    </p>
                `,
        },
      },
    },
  ],

  afterDelete: [
    {
      type: "deleteItem",
      category: "relationships",
      filter: {
        "from.id": "_id", // Delete relationships where task is the "from" side
        "from.kind": "tasks",
      },
    },
    {
      type: "deleteItem",
      category: "relationships",
      filter: {
        "to.id": "_id", // Delete relationships where task is the "to" side
        "to.kind": "tasks",
      },
    },
  ],

  forms: {
    read: {
      values: [
        { name: "title" },
        { name: "kind" },
        { name: "subkind" },
        { name: "status" },
        { name: "priority" },
        { name: "deliverables" },
        { name: "description" },
        { name: "scope" },
        { name: "scopeId" },
        { name: "data" },
        { name: "dataId" },
        { name: "dueAt" },
        { name: "assignees" },
        { name: "checklist" },
        { name: "attachments" },
        { name: "visibility" },
        { name: "meta.segmentId" },
        { name: "meta.deliverableId" },
        { name: "meta.shootSessionId" },
        { name: "_id" },
        { name: "seqId" },
      ],
    },
    create: {
      values: [
        {
          name: "scopeId",
          label: { en: "Parent", es: "Padre" },
          type: "hidden",
          validation: "textAllowEmptyString",
        },
        {
          name: "meta.segmentId",
          label: { en: "Segment ID", es: "ID de Segmento" },
          type: "hidden",
          validation: "objectId",
          required: false,
        },
        {
          name: "title",
          label: { en: "Task Title", es: "Título de la Tarea" },
          placeholder: { en: "e.g., Shoot wedding ceremony", es: "ej., Filmar ceremonia de boda" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "kind",
          label: { en: "Task Type", es: "Tipo de Tarea" },
          type: "select",
          validation: "text",
          defaultValue: "edit",
          options: [
            { value: "pre_production", name: { en: "Pre-Production", es: "Pre-Producción" } },
            { value: "filming", name: { en: "Filming", es: "Filmación" } },
            { value: "edit", name: { en: "Video Editing", es: "Edición de Video" } },
            { value: "audio", name: { en: "Audio", es: "Audio" } },
            { value: "graphics", name: { en: "Graphics/Animation", es: "Gráficos/Animación" } },
            { value: "backup", name: { en: "Backup/Archive", es: "Respaldo/Archivo" } },
            { value: "other", name: { en: "Other", es: "Otro" } },
          ],
        },
        {
          name: "subkind",
          label: { en: "Task Subtype", es: "Subtipo de Tarea" },
          type: "select",
          validation: "text",
          required: false,
          defaultValue: "other",
          options: [
            { value: "teaser", name: { en: "Teaser", es: "Adelanto" } },
            { value: "highlight", name: { en: "Highlight Film", es: "Video Destacado" } },
            { value: "short", name: { en: "Short Film", es: "Cortometraje" } },
            { value: "documentary", name: { en: "Documentary Film", es: "Documental" } },
            { value: "social", name: { en: "Social Media Edit", es: "Edición para Redes Sociales" } },
            { value: "love_story", name: { en: "Love Story", es: "Historia de Amor" } },
            { value: "proposal", name: { en: "Proposal Video", es: "Video de Propuesta" } },
            { value: "raw", name: { en: "Raw Footage", es: "Material en Bruto" } },
            { value: "other", name: { en: "Other", es: "Otro" } },
            { value: "ceremony", name: { en: "Ceremony", es: "Ceremonia" } },
            { value: "full", name: { en: "Full", es: "Completo" } },
          ],
        },
        {
          name: "priority",
          label: { en: "Priority", es: "Prioridad" },
          type: "select",
          validation: "text",
          defaultValue: "normal",
          options: [
            { value: "low", name: { en: "Low", es: "Baja" } },
            { value: "normal", name: { en: "Normal", es: "Normal" } },
            { value: "high", name: { en: "High", es: "Alta" } },
            { value: "urgent", name: { en: "Urgent", es: "Urgente" } },
          ],
        },
        {
          name: "status",
          label: { en: "Status", es: "Estado" },
          type: "select",
          defaultValue: "todo",
          validation: "text",
          options: [
            { value: "todo", name: { en: "To Do", es: "Por Hacer" } },
            { value: "ready", name: { en: "Ready", es: "Listo" } },
            { value: "in_progress", name: { en: "In Progress", es: "En Progreso" } },
            { value: "qa", name: { en: "QA", es: "Control de Calidad" } },
            { value: "review", name: { en: "Client Review", es: "Revisión del Cliente" } },
            { value: "done", name: { en: "Done", es: "Hecho" } },
            { value: "canceled", name: { en: "Canceled", es: "Cancelado" } },
            { value: "need", name: { en: "Need Information", es: "Requiere Información" } },
          ],
        },
        {
          name: "dueAt",
          label: { en: "Date", es: "Fecha" },
          type: "date",
          validation: "date",
          placeholder: { en: "Select deadline", es: "Selecciona la fecha límite" },
        },

        {
          name: "description",
          label: { en: "Description", es: "Descripción" },
          placeholder: { en: "Detailed task description, shot requirements, notes...", es: "Descripción detallada de la tarea, requisitos de toma, notas..." },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        // Assignment
        /*{
                name: "assignees",
                label: "Assigned Team Members",
                type: "multiSelectSearchable",
                validation: "text",
                keyToUseAsValue: "_id",
                keyToDisplay: "displayName",
                options: "userTenants",
            },*/
        // Checklist for equipment/requirements
        /*{
                name: "checklist",
                label: "Task Checklist",
                type: "arrayList",
                validation: "text",
                placeholder: "Add checklist items (equipment, shots, requirements...)",
                arrayItemFields: [
                    {
                        name: "label",
                        label: "Checklist Item",
                        type: "text",
                        validation: "text",
                        placeholder: "e.g., Camera battery charged, Backup memory cards",
                    },
                    {
                        name: "done",
                        label: "Completed",
                        type: "toggle",
                        validation: "boolean",
                        defaultValue: false,
                    },
                ],
            },*/
      ],
    },

    update: {
      afterUpdate: [
        /*{
                    type: "sendNotification",
                    triggerFields: ["status"],
                    condition: {
                        path: "status",
                        equals: "done",
                    },
                    recipients: {
                        type: "members",
                    },
                    notification: {
                        title: { en: "Task Completed", es: "Tarea completada" },
                        message: { en: "Task '{title}' has been marked as complete", es: "La tarea '{title}' ha sido marcada como completada" },
                        type: "success",
                        priority: "normal",
                        linkTo: {
                            category: "wedding_videography_tasks",
                            itemId: "_id",
                        },
                    },
                },*/
        // Broadcast refetch when visibility changes
        // TODO: Optimize to use role-based websocket rooms (Option 3) to only broadcast to affected users
        //       Currently broadcasts to entire tenant room (simple but less efficient for large tenants)
        {
          type: "broadcastRefetch",
          category: "tasks",
          triggerFields: ["visibility"],
        },
      ],

      related: [
        {
          name: "weddings",
          relatedValue: "scopeId",
          passedValue: "scopeId",
          showAtMain: true,
          /*showAsArrayList: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [{ key: "city", value: "city" }],
                    },*/
          // Filter segments array to only show the segment this task was created from
          arrayFilter: {
            arrayField: "segments",
            arrayIdField: "_id",
            strategy: "field",
            sourceField: "meta.segmentId",
            fallbackBehavior: "show_all", // Show all segments for old tasks without segmentId
          },
        },
        {
          name: "applied_deliverables",
          sectionTitle: { en: "Linked Deliverable", es: "Entregable Vinculado" },
          relatedValue: "_id",
          passedValue: "meta.deliverableId",
          showAtMain: true,
          itemsTable: {
            values: [
              { key: "Deliverable", label: { en: "Deliverable", es: "Entregable" }, value: "deliverableName" },
              {
                key: "Version",
                label: { en: "Version", es: "Versión" },
                value: "currentVersion",
                prefix: "V",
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
                className: "sm:justify-center",
              },
            ],
          },
        },
        {
          name: "shoot_sessions",
          sectionTitle: { en: "Linked Shoot Session", es: "Sesión de Rodaje Vinculada" },
          relatedValue: "_id",
          passedValue: "meta.shootSessionId",
          showAtMain: true,
        },
        {
          name: "memberships",
          label: { en: "Users Access", es: "Acceso de Usuarios" },
          relatedValue: "scopeId",
          renderGroup: {
            id: "taskManagement",
            label: { en: "Task Management", es: "Gestión de Tareas" },
            items: ["interests", "memberships"],
            tabs: {
              interests: { en: "Applications", es: "Aplicaciones" },
              memberships: { en: "Team Access", es: "Acceso del Equipo" },
            },
          },
          useInlineForm: true,
          showAtMainTop: true,
          passedValue: "_id",
          showListInput: true,
          allowAddNew: true,
          additionalDataValues: {
            scope: "tasks",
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
              icon: "FaEdit",
              color: "blue",
              actionType: "edit",
            },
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
          name: "interests",
          label: { en: "Task applications", es: "Aplicaciones de Tarea" },
          showAtMainTop: true,
          relatedValue: "scopeId",
          passedValue: "_id",
          showListInput: true,
          allowAddNew: false, // Only accept/decline existing interests
          partOfGroup: "taskManagement",
          badgeIndicator: {
            field: "status",
            value: "pending",
            color: "yellow",
            label: { en: "NEW", es: "NUEVO" },
          },
          additionalDataValues: {
            scope: "tasks",
          },
          itemsTable: {
            values: [
              {
                key: "Email",
                label: { en: "Email", es: "Correo" },
                value: "userDisplay.email",
              },
              {
                key: "Status",
                label: { en: "Status", es: "Estado" },
                value: "status",
              },
            ],
          },
          statusColors: {
            pending: "yellow",
            accepted: "green",
            declined: "red",
          },
          customActions: [
            {
              icon: "FaTimes",
              color: "red",
              actionType: "updateField",
              field: "status",
              value: "declined",
              showWhen: {
                field: "status",
                equals: "pending",
              },
              confirmModal: {
                active: true,
                titleText: { en: "Decline this application?", es: "¿Rechazar esta aplicación?" },
                bodyText: {
                  en: "The applicant will not be granted access to this task.",
                  es: "El postulante no recibirá acceso a esta tarea.",
                },
                confirmText: { en: "Decline", es: "Rechazar" },
                closeText: { en: "Cancel", es: "Cancelar" },
              },
            },
            {
              icon: "FaCheck",
              color: "green",
              actionType: "updateField",
              field: "status",
              value: "accepted",
              showWhen: {
                field: "status",
                equals: "pending",
              },
              confirmModal: {
                active: true,
                titleText: { en: "Accept this application?", es: "¿Aceptar esta aplicación?" },
                bodyText: {
                  en: "The applicant will be granted access to this task and related project/wedding data.",
                  es: "El postulante recibirá acceso a esta tarea y a los datos del proyecto/boda relacionados.",
                },
                confirmText: { en: "Accept", es: "Aceptar" },
                closeText: { en: "Cancel", es: "Cancelar" },
              },
            },
            {
              icon: "FaUserMinus",
              color: "red",
              actionType: "delete",
              showWhen: {
                field: "status",
                notEquals: "pending",
              },
              confirmModal: {
                active: true,
                titleText: { en: "Remove this user?", es: "¿Eliminar este usuario?" },
                bodyText: {
                  en: "This will remove the interest record. Note: If already accepted, you may also need to remove them from memberships.",
                  es: "Esto eliminará el registro de interés. Nota: si ya fue aceptado, también deberás eliminarlo de las membresías.",
                },
                confirmText: { en: "Remove", es: "Eliminar" },
                closeText: { en: "Cancel", es: "Cancelar" },
              },
            },
          ],
          onAcceptance: {
            hooks: [
              {
                type: "newItem",
                category: "memberships",
                staticValues: {
                  role: "assignee",
                  direct: true,
                },
                insertedItemValues: {
                  scope: "scope",
                  scopeId: "scopeId",
                  userTenantId: "userTenantId",
                  tenantId: "tenantId",
                },
                fromDbValues: [
                  {
                    name: "userTenants",
                    dynamicData: [
                      {
                        key: "_id",
                        value: "userTenantId",
                      },
                    ],
                    valuesToUse: [
                      {
                        key: "userDisplay.name",
                        value: "display.name",
                      },
                      {
                        key: "userDisplay.email",
                        value: "display.email",
                      },
                    ],
                  },
                ],
              },
            ],
            applyAccessMirroring: true,
          },
        },

        {
          name: "fileSystem",
          label: { en: "Tasks Files", es: "Archivos de Tareas" },
          showAtMain: true,
          customComponent: "FileListDisplay",
          relatedValue: "parentItemId",
          passedValue: "_id",
          rootName: "tasks",
          aditionalDataForFetching: {
            parentCategory: "tasks",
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
            parentScope: "tasks",
          },
        },
      ],

      values: [
        {
          name: "title",
          label: { en: "Task Title", es: "Título de la Tarea" },
          placeholder: { en: "e.g., Shoot wedding ceremony", es: "ej., Filmar ceremonia de boda" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "visibility",
          label: { en: "visibility", es: "visibilidad" },
          type: "select",
          validation: "text",
          options: [
            {
              value: "private",
              name: { en: "private", es: "privado" },
            },
            {
              value: "public",
              name: { en: "public", es: "público" },
            },
            {
              value: "videographers",
              name: { en: "videographers", es: "videógrafos" },
            },
            {
              value: "admin_team",
              name: { en: "admin team", es: "equipo administrativo" },
            },
          ],
        },
        /* {
                    name: "scope",
                    label: "Parent Type",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "projects", name: "Project" },
                        { value: "weddings", name: "Wedding" },
                        { value: "tasks", name: "Task" },
                    ],
                },
                {
                    name: "scopeId",
                    label: "Parent Item",
                    type: "searchableSelect",
                    validation: "textAllowEmptyString",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "title",
                    options: "projects",
                },*/
        {
          name: "kind",
          label: { en: "Task Type", es: "Tipo de Tarea" },
          type: "select",
          validation: "text",
          options: [
            { value: "pre_production", name: { en: "Pre-Production", es: "Pre-Producción" } },
            { value: "filming", name: { en: "Filming", es: "Filmación" } },
            { value: "edit", name: { en: "Video Editing", es: "Edición de Video" } },
            { value: "audio", name: { en: "Audio", es: "Audio" } },
            { value: "graphics", name: { en: "Graphics/Animation", es: "Gráficos/Animación" } },
            { value: "backup", name: { en: "Backup/Archive", es: "Respaldo/Archivo" } },
            { value: "other", name: { en: "Other", es: "Otro" } },
          ],
        },
        {
          name: "subkind",
          label: { en: "Task Subtype", es: "Subtipo de Tarea" },
          type: "select",
          validation: "text",
          required: false,
          options: [
            // Filming subtypes
            /*{ value: "rehearsal", name: "Rehearsal" },
                        { value: "ceremony", name: "Ceremony" },
                        { value: "reception", name: "Reception" },
                        { value: "getting_ready", name: "Getting Ready" },
                        { value: "first_look", name: "First Look" },
                        { value: "event", name: "Event" },
                        { value: "other", name: "Other" },*/
            { value: "teaser", name: { en: "Teaser", es: "Adelanto" } },
            { value: "highlight", name: { en: "Highlight", es: "Destacado" } },
            { value: "short", name: { en: "Short Film", es: "Cortometraje" } },
            { value: "documentary", name: { en: "Documentary film", es: "Documental" } },
            { value: "social", name: { en: "Social media edit", es: "Edición para redes sociales" } },
            { value: "love_story", name: { en: "Love Story", es: "Historia de Amor" } },
            { value: "proposal", name: { en: "Proposal Video", es: "Video de Propuesta" } },
            { value: "raw", name: { en: "Raw footage", es: "Material en bruto" } },
            { value: "other", name: { en: "Other", es: "Otro" } },
            { value: "ceremony", name: { en: "Ceremony", es: "Ceremonia" } },
            { value: "full", name: { en: "Full", es: "Completo" } },
          ],
        },
        {
          name: "priority",
          label: { en: "Priority", es: "Prioridad" },
          type: "select",
          validation: "text",
          options: [
            { value: "low", name: { en: "Low", es: "Baja" } },
            { value: "normal", name: { en: "Normal", es: "Normal" } },
            { value: "high", name: { en: "High", es: "Alta" } },
            { value: "urgent", name: { en: "Urgent", es: "Urgente" } },
          ],
        },
        {
          name: "status",
          label: { en: "Status", es: "Estado" },
          type: "select",
          validation: "text",
          options: [
            { value: "todo", name: { en: "To Do", es: "Por Hacer" } },
            { value: "in_progress", name: { en: "In Progress", es: "En Progreso" } },
            { value: "review", name: { en: "Under Review", es: "En Revisión" } },
            { value: "done", name: { en: "Done", es: "Hecho" } },
            { value: "canceled", name: { en: "Canceled", es: "Cancelado" } },
            { value: "need", name: { en: "Need Information", es: "Requiere Información" } },
          ],
        },
        {
          name: "dueAt",
          label: { en: "Date", es: "Fecha" },
          type: "date",
          validation: "date",
        },
        {
          name: "deliverables",
          label: { en: "Deliverables", es: "Entregables" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },

        {
          name: "description",
          label: { en: "Description", es: "Descripción" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
      ],
    },
  },
  visibility: {
    rules: {
      private: {
        allowedRoles: [],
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
      admin_team: {
        allowedRoles: ["owner", "admin"],
        allowCreator: true,
        allowOwner: true,
        allowAssignees: false,
        allowTenantOwner: true,
      },
      videographers: {
        allowedRoles: ["owner", "admin", "videographer"],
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
      "videographers",
      "production_team",
      "admin_team",
    ],
    defaultVisibility: "private",
  } as VisibilityConfig,

  // Access mirroring configuration - mirrors task memberships to parent projects and weddings
  accessMirroring: {
    enabled: true,
    targets: [
      {
        category: "projects", // Mirror task access to projects
        relationField: "scopeId", // task.scopeId → projects._id
        strategy: "direct",
      },
      {
        category: "weddings", // Mirror task access to weddings
        relationField: "scopeId", // task.scopeId → weddings.scopeId
        strategy: "indirect",
        matchField: "scopeId",
      },
    ],
  } as AccessMirroringConfig,

  // Custom action hooks configuration
  customActionHooks: {
    showInterest: {
      type: "newItem",
      category: "interests",
      staticValues: {
        status: "pending",
        scope: "tasks",
      },
      userValues: {
        tenantId: "userTenant.tenantId._id",
        userTenantId: "userTenant._id",
      },
      valuesToUseForNewItem: [
        {
          keyForNewItem: "scopeId",
          keyToGetValueFrom: "_id",
        },
        {
          keyForNewItem: "scope",
          staticValue: "tasks",
        },
      ],
    },
    notifyVideographers: {
      type: "sendNotification",
      recipients: {
        type: "roles",
        roles: ["videographer"],
      },
      notification: {
        title: { en: "New Task Available", es: "Nueva tarea disponible" },
        message: { en: "Check out this {kind} - {subkind} task: {title}", es: "Revisa esta tarea de {kind} - {subkind}: {title}" },
        type: "info",
        priority: "high",
        linkTo: {
          category: "wedding_videography_tasks",
          itemId: "_id",
        },
      },
    },
  },

  // Membership notifications - notifies users when they get access to tasks
  /*membershipNotifications: {
        onCreate: {
            enabled: true,
            notification: {
                title: { en: "Task Access Granted", es: "Acceso a tarea otorgado" },
                message: { en: "You've been added to task: {title}", es: "Se te agregó a la tarea: {title}" },
                type: "info",
                priority: "normal",
                linkTo: {
                    category: "wedding_videography_tasks",
                    itemId: "scopeId",
                },
            },
        },
    },*/
};

export default wedding_videography_tasks;
