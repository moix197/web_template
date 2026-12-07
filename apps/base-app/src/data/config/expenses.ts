import { defineCategoryConfig } from "@moix197/helpers";
import { GiPayMoney } from "@react-icons/all-files/gi/GiPayMoney";

const expenses = defineCategoryConfig({
  data: {
    name: "expenses",
    singularName: { en: "expense", es: "gasto" },
    pluralName: { en: "expenses", es: "gastos" },
    icon: GiPayMoney,
    navOrder: 6,
    navParent: "library",
    navParentDef: {
      key: "library",
      label: { en: "Library", es: "Biblioteca" },
      icon: "",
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
      { key: "title", label: { en: "Title", es: "Título" }, value: "title", className: "!col-span-4" },
      {
        key: "amount",
        label: { en: "Amount", es: "Monto" },
        value: "amount",
        className: "!col-span-1 justify-center",
      },
      {
        key: "quantity",
        label: { en: "Quantity", es: "Cantidad" },
        value: "quantity",
        className: "!col-span-1 justify-center",
      },
      { key: "status", label: { en: "Status", es: "Estado" }, value: "status", type: "badge" },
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
      modifiedValues: [
        {
          name: "periodMonth",
          rule: "dateToYearMonthString",
          valueToUse: "incurredAt",
        },
      ],
      fromDbValues: [
        {
          name: "contacts",
          dynamicData: [
            {
              key: "_id",
              value: "vendor",
            },
          ],
          valuesToUse: [
            {
              key: "vendorDisplay.name",
              value: "displayName",
            },
            {
              key: "vendorDisplay.email",
              value: "email",
            },
          ],
        },
      ],
    },
  ],
  forms: {
    read: {
      values: [
        { name: "title" },
        { name: "status" },
        { name: "amount" },
        { name: "currency" },
        { name: "quantity" },
        { name: "category" },
        { name: "vendor" },
        { name: "vendorName" },
        { name: "cadence" },
        { name: "incurredAt" },
      ],
    },
    create: {
      values: [
        {
          name: "title",
          label: { en: "title", es: "título" },
          placeholder: {
            en: "Enter your expense title here",
            es: "Ingrese aquí el título de su gasto",
          },
          type: "text",
          validation: "textAllowEmptyString",
        },
        {
          name: "amount",
          label: { en: "amount", es: "monto" },
          placeholder: {
            en: "Enter your amount here",
            es: "Ingrese aquí el monto",
          },
          type: "number",
          validation: "price",
        },
        {
          name: "cadence",
          label: { en: "charged metric", es: "métrica de cobro" },
          type: "select",
          validation: "text",
          defaultValue: "per_unit",
          options: [
            { value: "once", name: { en: "Once", es: "Una vez" } },
            { value: "unit", name: { en: "Unit", es: "Unidad" } },
            { value: "hour", name: { en: "Hour", es: "Hora" } },
            { value: "month", name: { en: "monthly", es: "mensual" } },
            { value: "year", name: { en: "annual", es: "anual" } },
          ],
        },
        {
          name: "quantity",
          label: { en: "quantity", es: "cantidad" },
          placeholder: {
            en: "Enter your expense quantity here",
            es: "Ingrese aquí la cantidad del gasto",
          },
          type: "number",
          validation: "number",
        },
        {
          name: "currency",
          label: { en: "CurreNcy", es: "Moneda" },
          type: "select",
          defaultValue: "USD",
          validation: "text",
          options: [
            { value: "USD", name: "USD" },
            { value: "ARS", name: "ARS" },
          ],
        },
        {
          name: "category",
          label: { en: "Category", es: "Categoría" },
          placeholder: {
            en: "enter your category here",
            es: "Ingrese aquí su categoría",
          },
          type: "select",
          defaultValue: "others",
          validation: "text",
          options: [
            { value: "marketing", name: { en: "marketing", es: "marketing" } },
            { value: "resources", name: { en: "resources", es: "recursos" } },
            { value: "others", name: { en: "others", es: "otros" } },
          ],
        },
        {
          name: "vendor",
          label: { en: "vendor", es: "proveedor" },
          type: "searchableSelect",
          validation: "text",
          keyToUseAsValue: "_id",
          keyToDisplay: "email",
          optionsFilter: {
            key: "roles",
            value: "vendor",
          },
          /*setExtraValueFromOptions: [
                    {
                        key: "vendorDisplay.email",
                        value: "email",
                    },
                ],*/
          options: "contacts",
        },
        /*{
                name: "vendorEmail",
                type: "setFromExistingField",
                setFrom: "vendor",
                validation: "text",
            },*/
        {
          name: "incurredAt",
          label: { en: "Apply expense to month", es: "Aplicar gasto al mes" },
          type: "date",
          validation: "date",
        },
      ],
    },
    update: {
      // Keep the derived fields in sync with their sources. Update payloads
      // carry only the changed fields, so each recompute is gated on its source.
      beforeUpdate: [
        {
          type: "addValue",
          triggerFields: ["incurredAt"],
          modifiedValues: [
            {
              name: "periodMonth",
              rule: "dateToYearMonthString",
              valueToUse: "incurredAt",
            },
          ],
        },
        {
          // A cleared vendor (null; "" is rejected by validation) clears its display.
          type: "addValue",
          triggerFields: ["vendor"],
          condition: { path: "vendor", equals: null },
          staticValues: { vendorDisplay: null },
        },
        {
          type: "addValue",
          triggerFields: ["vendor"],
          // changedFields are the raw payload keys: skip when the vendor did not
          // reach the validated values (e.g. stripped by field permissions).
          condition: { path: "vendor", exists: true },
          fromDbValues: [
            {
              name: "contacts",
              dynamicData: [
                {
                  key: "_id",
                  value: "vendor",
                },
              ],
              valuesToUse: [
                {
                  key: "vendorDisplay.name",
                  value: "displayName",
                },
                {
                  key: "vendorDisplay.email",
                  value: "email",
                },
              ],
            },
          ],
        },
      ],
      values: [
        {
          name: "title",
          label: { en: "title", es: "título" },
          placeholder: {
            en: "Enter your expense title here",
            es: "Ingrese aquí el título de su gasto",
          },
          type: "text",
          validation: "letters",
        },
        {
          name: "amount",
          label: { en: "amount", es: "monto" },
          placeholder: {
            en: "Enter your amount here",
            es: "Ingrese aquí el monto",
          },
          type: "number",
          validation: "price",
        },
        {
          name: "cadence",
          label: { en: "charged metric", es: "métrica de cobro" },
          type: "select",
          validation: "text",
          defaultValue: "per_unit",
          options: [
            { value: "per_unit", name: { en: "Unit", es: "Unidad" } },
            { value: "one_time", name: { en: "Once", es: "Una vez" } },
            { value: "per_hour", name: { en: "Hour", es: "Hora" } },
            { value: "monthly", name: { en: "monthly", es: "mensual" } },
            { value: "annual", name: { en: "annual", es: "anual" } },
          ],
        },
        {
          name: "quantity",
          label: { en: "quantity", es: "cantidad" },
          placeholder: {
            en: "Enter your expense quantity here",
            es: "Ingrese aquí la cantidad del gasto",
          },
          type: "number",
          validation: "number",
        },
        {
          name: "currency",
          label: { en: "CurreNcy", es: "Moneda" },
          type: "select",
          defaultValue: "USD",
          validation: "text",
          options: [
            { value: "USD", name: "USD" },
            { value: "ARS", name: "ARS" },
          ],
        },
        {
          name: "category",
          label: { en: "Category", es: "Categoría" },
          placeholder: {
            en: "enter your category here",
            es: "Ingrese aquí su categoría",
          },
          type: "select",
          defaultValue: "others",
          validation: "text",
          options: [
            { value: "marketing", name: { en: "marketing", es: "marketing" } },
            { value: "resources", name: { en: "resources", es: "recursos" } },
            { value: "others", name: { en: "others", es: "otros" } },
          ],
        },
        {
          name: "vendor",
          label: { en: "vendor", es: "proveedor" },
          type: "searchableSelect",
          validation: "text",
          keyToUseAsValue: "_id",
          keyToDisplay: "email",
          optionsFilter: {
            key: "roles",
            value: "vendor",
          },
          options: "contacts",
        },
        {
          name: "incurredAt",
          label: { en: "Apply expense to month", es: "Aplicar gasto al mes" },
          type: "date",
          validation: "date",
        },
      ],
    },
  },
});

export default expenses;
