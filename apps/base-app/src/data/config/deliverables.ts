import { defineCategoryConfig } from "@moix197/helpers";
import { FaFileAlt } from "@react-icons/all-files/fa/FaFileAlt";

const deliverables = defineCategoryConfig({
  data: {
    name: "deliverables",
    singularName: { en: "Deliverable", es: "Entregable" },
    pluralName: { en: "Deliverables", es: "Entregables" },
    icon: FaFileAlt,
    scope: "all",
    navOrder: 4,
    navParent: "library",
    navParentDef: { key: "library", label: { en: "Library", es: "Biblioteca" }, icon: "", navOrder: 4 },
  },
  postCreationBehavior: {
    action: "redirect",
    delay: 5000,
    showToast: true,
    clearForm: true,
  },
  itemsTable: {
    values: [
      { key: "Name", label: { en: "Name", es: "Nombre" }, value: "name", className: "col-span-2" },
      { key: "Description", label: { en: "Description", es: "Descripción" }, value: "description", className: "col-span-2" },
      { key: "Status", label: { en: "Status", es: "Estado" }, value: "status", className: "sm:justify-center" },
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
        createdBy: "userTenant._id",
        tenantId: "userTenant.tenantId._id",
        "createdByDisplay.name": "userTenant.display.name",
        "createdByDisplay.email": "userTenant.display.email",
      },
      staticValues: {
        status: "active",
      },
    },
  ],

  forms: {
    read: {
      values: [
        { name: "name" },
        { name: "description" },
        { name: "status" },
        { name: "seqId" },
      ],
    },
    create: {
      values: [
        {
          name: "name",
          label: { en: "Deliverable Name", es: "Nombre del Entregable" },
          placeholder: { en: "e.g., Final Edit, Highlight Reel, Raw Footage", es: "ej., Edición Final, Reel de Destacados, Material en Bruto" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "description",
          label: { en: "Description (Optional)", es: "Descripción (Opcional)" },
          placeholder: { en: "Describe what this deliverable includes", es: "Describe qué incluye este entregable" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "status",
          label: { en: "Status", es: "Estado" },
          type: "select",
          defaultValue: "active",
          validation: "text",
          options: [
            { value: "active", name: { en: "Active", es: "Activo" } },
            { value: "inactive", name: { en: "Inactive", es: "Inactivo" } },
          ],
        },
      ],
    },
    update: {
      values: [
        {
          name: "name",
          label: { en: "Deliverable Name", es: "Nombre del Entregable" },
          placeholder: { en: "e.g., Final Edit, Highlight Reel, Raw Footage", es: "ej., Edición Final, Reel de Destacados, Material en Bruto" },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "description",
          label: { en: "Description (Optional)", es: "Descripción (Opcional)" },
          placeholder: { en: "Describe what this deliverable includes", es: "Describe qué incluye este entregable" },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "status",
          label: { en: "Status", es: "Estado" },
          type: "select",
          validation: "text",
          options: [
            { value: "active", name: { en: "Active", es: "Activo" } },
            { value: "inactive", name: { en: "Inactive", es: "Inactivo" } },
          ],
        },
      ],
    },
  },
});

export default deliverables;
