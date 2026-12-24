import { defineCategoryConfig } from "@moix197/helpers";
import { productExtras } from "../../lib/productExtras";
import { FaBoxes } from "@react-icons/all-files/fa/FaBoxes";
import { ImBooks } from "@react-icons/all-files/im/ImBooks";

const addons = defineCategoryConfig({
  data: {
    name: "addons",
    singularName: { en: "Addon", es: "Complemento" },
    pluralName: { en: "Addons", es: "Complementos" },
    icon: FaBoxes,
    scope: "all",
    navOrder: 8,
    navParent: "library",
    navParentDef: {
      key: "library",
      label: { en: "Library", es: "Biblioteca" },
      icon: ImBooks,
      navOrder: 4,
    },
  },
  postCreationBehavior: {
    action: "redirect",
    delay: 5000, // 3-second countdown
    showToast: true,
    clearForm: true,
  },
  itemsTable: {
    values: [
      { key: "name", label: { en: "Name", es: "Nombre" }, value: "name", className: "col-span-2" },
      {
        key: "basePrice",
        label: { en: "Base Price", es: "Precio Base" },
        value: "basePrice",
        className: "justify-center",
      },
      { key: "currency", label: { en: "Currency", es: "Moneda" }, value: "currency", className: "justify-center" },
      { key: "unit", label: { en: "Unit", es: "Unidad" }, value: "unit", className: "justify-center" },
      {
        key: "status",
        label: { en: "Status", es: "Estado" },
        value: "status",
        className: "justify-center",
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
        createdBy: "userTenant._id",
        tenantId: "userTenant.tenantId._id",
        "createdByDisplay.name": "userTenant.display.name",
        "createdByDisplay.email": "userTenant.display.email",
      },
      staticValues: {
        status: "active",
        applicableScopes: productExtras?.parents ?? [],
      },
    },
  ],

  forms: {
    read: {
      values: [
        { name: "name" },
        { name: "description" },
        { name: "basePrice" },
        { name: "tax" },
        { name: "discount" },
        { name: "currency" },
        { name: "unit" },
        { name: "applicableScopes" },
        { name: "status" },
        { name: "seqId" },
      ],
    },
    create: {
      values: [
        {
          name: "name",
          label: { en: "Addon Name", es: "Nombre del Complemento" },
          placeholder: {
            en: "e.g., Raw Footage, Extra Hour, Additional Photographer",
            es: "ej., Material en Bruto, Hora Extra, Fotógrafo Adicional",
          },
          type: "text",
          validation: "text",
        },
        {
          name: "currency",
          label: { en: "Currency", es: "Moneda" },
          placeholder: { en: "Select currency", es: "Seleccionar moneda" },
          defaultValue: "USD",
          type: "select",
          validation: "text",
          options: [
            { value: "USD", name: "USD" },
            { value: "EUR", name: "EUR" },
            { value: "ARS", name: "ARS" },
          ],
        },
        {
          name: "unit",
          label: { en: "Measurement Unit", es: "Unidad de Medida" },
          type: "select",
          validation: "text",
          defaultValue: "per_unit",
          options: [
            { value: "once", name: { en: "Once", es: "Una vez" } },
            { value: "unit", name: { en: "Unit", es: "Unidad" } },
            { value: "hour", name: { en: "Hour", es: "Hora" } },
            { value: "month", name: { en: "Monthly", es: "Mensual" } },
            { value: "year", name: { en: "Annual", es: "Anual" } },
          ],
        },
        {
          name: "basePrice",
          label: { en: "Base Price", es: "Precio Base" },
          placeholder: { en: "Enter the base price", es: "Ingresa el precio base" },
          type: "number",
          validation: "price",
        },
        {
          name: "tax",
          label: { en: "Tax %", es: "Impuesto %" },
          placeholder: { en: "Enter the plan tax here", es: "Ingresa el impuesto del plan aquí" },
          type: "number",
          validation: "number",
        },
        {
          name: "discount",
          label: { en: "Discount %", es: "Descuento %" },
          placeholder: { en: "Enter the plan discount here", es: "Ingresa el descuento del plan aquí" },
          type: "number",
          validation: "number",
        },
        {
          name: "totalPrice",
          label: { en: "Total Price (Auto-calculated)", es: "Precio Total (Auto-calculado)" },
          type: "calculated",
          calculation: "priceWithTaxAndDiscount",
          calculationFields: {
            basePrice: "basePrice",
            tax: "tax",
            discount: "discount",
            currency: "currency",
          },
          validation: "price",
        },

        {
          name: "description",
          label: { en: "Description", es: "Descripción" },
          placeholder: {
            en: "Describe what this addon includes",
            es: "Describe qué incluye este complemento",
          },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
      ],
    },
    update: {
      values: [
        {
          name: "name",
          label: { en: "Addon Name", es: "Nombre del Complemento" },
          placeholder: {
            en: "e.g., Raw Footage, Extra Hour",
            es: "ej., Material en Bruto, Hora Extra",
          },
          type: "text",
          validation: "text",
        },
        {
          name: "currency",
          label: { en: "Currency", es: "Moneda" },
          placeholder: { en: "Select currency", es: "Seleccionar moneda" },
          type: "select",
          validation: "text",
          options: [
            { value: "USD", name: "USD" },
            { value: "EUR", name: "EUR" },
            { value: "ARS", name: "ARS" },
          ],
        },
        {
          name: "basePrice",
          label: { en: "Price", es: "Precio" },
          placeholder: { en: "Enter the base price", es: "Ingresa el precio base" },
          type: "number",
          validation: "price",
        },
        {
          name: "tax",
          label: { en: "Tax %", es: "Impuesto %" },
          placeholder: { en: "Enter the plan tax here", es: "Ingresa el impuesto del plan aquí" },
          type: "number",
          validation: "price",
        },
        {
          name: "discount",
          label: { en: "Discount %", es: "Descuento %" },
          placeholder: { en: "Enter the plan discount here", es: "Ingresa el descuento del plan aquí" },
          type: "number",
          validation: "price",
        },
        {
          name: "totalPrice",
          label: { en: "Total Price (Auto-calculated)", es: "Precio Total (Auto-calculado)" },
          type: "calculated",
          calculation: "priceWithTaxAndDiscount",
          calculationFields: {
            basePrice: "basePrice",
            tax: "tax",
            discount: "discount",
            currency: "currency",
          },
          validation: "price",
        },
        {
          name: "unit",
          label: { en: "Measurement Unit", es: "Unidad de Medida" },
          type: "select",
          validation: "text",
          defaultValue: "per_unit",
          options: [
            { value: "once", name: { en: "Once", es: "Una vez" } },
            { value: "unit", name: { en: "Unit", es: "Unidad" } },
            { value: "hour", name: { en: "Hour", es: "Hora" } },
            { value: "month", name: { en: "Monthly", es: "Mensual" } },
            { value: "year", name: { en: "Annual", es: "Anual" } },
          ],
        },

        /*{
                    name: "applicableScopes",
                    label: "Applicable To (Optional)",
                    placeholder: "Select which categories can use this addon",
                    type: "multiValue",
                    validation: "textAllowEmptyString",
                },*/
        {
          name: "status",
          label: { en: "Status", es: "Estado" },
          type: "select",
          validation: "text",
          options: [
            { value: "active", name: { en: "Active", es: "Activo" } },
            { value: "inactive", name: { en: "Inactive", es: "Inactivo" } },
            { value: "paused", name: { en: "Paused", es: "Pausado" } },
          ],
        },
        {
          name: "description",
          label: { en: "Description", es: "Descripción" },
          placeholder: {
            en: "Describe what this addon includes",
            es: "Describe qué incluye este complemento",
          },
          type: "textarea",
          validation: "textAllowEmptyString",
        },
      ],
    },
  },
});

export default addons;
