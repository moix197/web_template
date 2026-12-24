import { defineCategoryConfig } from "@moix197/helpers";
import { FaUserFriends } from "@react-icons/all-files/fa/FaUserFriends";
import { ImBooks } from "@react-icons/all-files/im/ImBooks";
//TODO IMPORTANT
//PROPAGATE ANY EMAIL CHANGE TO DOCUMENTS
//THAT MAY BE REFERENCING THIS EMAIL.

const contacts = defineCategoryConfig({
  data: {
    name: "contacts",
    singularName: { en: "Contact", es: "Contacto" },
    pluralName: { en: "Contacts", es: "Contactos" },
    icon: FaUserFriends,
    navOrder: 4,
    navParent: "library",
    navParentDef: {
      key: "library",
      label: { en: "Library", es: "Biblioteca" },
      icon: ImBooks,
      navOrder: 4,
    },
    privateFields: ["givenName", "familyName", "companyName", "addresses", "taxId", "customerProfile", "vendorProfile", "tags", "notes", "userTenantId", "seqId"],
  },
  allowCreateInBulk: true,
  postCreationBehavior: {
    action: "redirect",
    delay: 5000, // 3-second countdown
    showToast: true,
    clearForm: true,
  },
  itemsTable: {
    values: [
      {
        key: "name",
        label: { en: "Name", es: "Nombre" },
        value: "displayName",
      },
      {
        key: "email",
        label: { en: "Email", es: "Correo" },
        value: "email",
        className: "!col-span-3",
      },
      {
        key: "Type",
        label: { en: "Type", es: "Tipo" },
        value: "kind",
        className: "sm:justify-center",
      },
      {
        key: "Status",
        label: { en: "Status", es: "Estado" },
        type: "status",
        value: "status",
        className: "!col-span-1 sm:justify-center",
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
      fromDbValues: [
        {
          name: "userTenants",
          skipNotFound: true,
          dynamicData: [
            {
              key: "displayName",
              value: "email",
            },
            {
              key: "tenantId",
              value: "tenantId",
            },
          ],
          valuesToUse: [
            {
              key: "userTenantId",
              value: "_id",
            },
          ],
        },
      ],
    },
  ],
  forms: {
    read: {
      values: [
        { name: "displayName" },
        { name: "email" },
        { name: "phones" },
        { name: "kind" },
        { name: "roles" },
        { name: "defaultCurrency" },
        { name: "status" },
      ],
    },
    create: {
      values: [
        {
          name: "displayName",
          label: { en: "Name", es: "Nombre" },
          placeholder: { en: "Enter the customer name here", es: "Ingresa el nombre del cliente aquí" },
          type: "text",
          validation: "text",
        },
        {
          name: "email",
          label: { en: "Email", es: "Correo" },
          placeholder: { en: "Enter the customer email here", es: "Ingresa el correo del cliente aquí" },
          type: "text",
          validation: "email",
        },
        {
          name: "kind",
          label: { en: "Type", es: "Tipo" },
          type: "searchableSelect",
          defaultValue: "person",
          validation: "text",
          options: [
            { value: "person", name: { en: "person", es: "persona" } },
            { value: "organization", name: { en: "organization", es: "organización" } },
          ],
        },
        {
          name: "defaultCurrency",
          label: { en: "Default currency", es: "Moneda predeterminada" },
          type: "searchableSelect",
          validation: "text",
          defaultValue: "USD",
          options: [
            { value: "USD", name: { en: "USD", es: "USD" } },
            { value: "ARS", name: { en: "ARS", es: "ARS" } },
          ],
        },
        {
          name: "roles",
          label: { en: "Roles", es: "Roles" },
          type: "multiSearchableSelect",
          validation: "text",
          options: [
            { value: "lead", name: { en: "lead", es: "prospecto" } },
            { value: "customer", name: { en: "customer", es: "cliente" } },
            { value: "vendor", name: { en: "vendor", es: "proveedor" } },
            { value: "partner", name: { en: "partner", es: "socio" } },
          ],
        },
      ],
    },
    update: {
      values: [
        {
          name: "status",
          statusLabels: ["active", "inactive", "paused"],
          type: "updateToggle",
          validation: "text",
        },
        {
          name: "displayName",
          label: { en: "Name", es: "Nombre" },
          placeholder: { en: "Enter the customer name here", es: "Ingresa el nombre del cliente aquí" },
          type: "text",
          validation: "text",
        },
        {
          name: "email",
          label: { en: "Email", es: "Correo" },
          placeholder: { en: "Enter the customer email here", es: "Ingresa el correo del cliente aquí" },
          type: "text",
          validation: "email",
        },
        {
          name: "kind",
          label: { en: "Type", es: "Tipo" },
          type: "searchableSelect",
          validation: "text",
          options: [
            { value: "person", name: { en: "person", es: "persona" } },
            { value: "organization", name: { en: "organization", es: "organización" } },
          ],
        },
        {
          name: "defaultCurrency",
          label: { en: "Default currency", es: "Moneda predeterminada" },
          type: "searchableSelect",
          validation: "text",
          options: [
            { value: "USD", name: { en: "USD", es: "USD" } },
            { value: "ARS", name: { en: "ARS", es: "ARS" } },
          ],
        },
        {
          name: "roles",
          label: { en: "Roles", es: "Roles" },
          type: "multiSearchableSelect",
          validation: "text",
          options: [
            { value: "lead", name: { en: "lead", es: "prospecto" } },
            { value: "customer", name: { en: "customer", es: "cliente" } },
            { value: "vendor", name: { en: "vendor", es: "proveedor" } },
            { value: "partner", name: { en: "partner", es: "socio" } },
          ],
        },
      ],
    },
  },
});

export default contacts;
