import { FaFileAlt } from "@react-icons/all-files/fa/FaFileAlt";

const deliverables = {
  data: {
    name: "deliverables",
    singularName: "Deliverable",
    pluralName: "Deliverables",
    icon: FaFileAlt,
    scope: "all",
    navOrder: 4,
    navParent: "library",
    navParentDef: { key: "library", label: "Library", icon: "", navOrder: 4 },
  },
  postCreationBehavior: {
    action: "redirect",
    delay: 5000,
    showToast: true,
    clearForm: true,
  },
  itemsTable: {
    values: [
      { key: "Name", value: "name", className: "col-span-2" },
      { key: "Description", value: "description", className: "col-span-2" },
      { key: "Status", value: "status", className: "sm:justify-center" },
      {
        key: "Actions",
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
          label: "Deliverable Name",
          placeholder: "e.g., Final Edit, Highlight Reel, Raw Footage",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "description",
          label: "Description (Optional)",
          placeholder: "Describe what this deliverable includes",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "status",
          label: "Status",
          type: "select",
          defaultValue: "active",
          validation: "text",
          options: [
            { value: "active", name: "Active" },
            { value: "inactive", name: "Inactive" },
          ],
        },
      ],
    },
    update: {
      values: [
        {
          name: "name",
          label: "Deliverable Name",
          placeholder: "e.g., Final Edit, Highlight Reel, Raw Footage",
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "description",
          label: "Description (Optional)",
          placeholder: "Describe what this deliverable includes",
          type: "textarea",
          validation: "textAllowEmptyString",
        },
        {
          name: "status",
          label: "Status",
          type: "select",
          validation: "text",
          options: [
            { value: "active", name: "Active" },
            { value: "inactive", name: "Inactive" },
          ],
        },
      ],
    },
  },
};

export default deliverables;
