import { FaArchive } from "@react-icons/all-files/fa/FaArchive";
import { ImBooks } from "@react-icons/all-files/im/ImBooks";
import { defineCategoryConfig } from "@moix197/helpers";
import { planListNames, productExtras } from "../../lib/productExtras";

const plans = defineCategoryConfig({
  data: {
    name: "plans",
    singularName: { en: "Plan", es: "Plan" },
    pluralName: { en: "Plans", es: "Planes" },
    icon: FaArchive,
    scope: "all",
    navOrder: 7,
    navParent: "library",
    navParentDef: {
      key: "library",
      label: { en: "Library", es: "Biblioteca" },
      icon: ImBooks,
      navOrder: 4,
    },
  },
  allowCreateInBulk: true,
  postCreationBehavior: {
    action: "redirect",
    delay: 5000, // 3-second countdown
    showToast: true,
    clearForm: true,
  },
  access: {
    system: {
      create: ["owner"],
      read: ["owner"],
      update: ["owner"],
      delete: ["owner"],
    },
    tenant: {
      create: ["owner"],
      read: ["owner"],
      update: ["owner"],
      delete: ["owner"],
    },
  },
  itemsTable: {
    values: [
      { key: "name", label: { en: "Name", es: "Nombre" }, value: "name", className: "col-span-2" },
      { key: "price", label: { en: "Price", es: "Precio" }, value: "price", className: "justify-center" },
      {
        key: "Live",
        label: { en: "Live", es: "Activo" },
        type: "isActive",
        value: "isActive",
        className: "justify-center !col-span-1",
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
      condition: {
        path: "userTenant.tenantId.isSystem",
        equals: true,
      },
      staticValues: {
        ownerType: "system",
        status: "active",
        targetType: "tenant",
      },
    },
    {
      type: "addValue",
      modifiedValues: [
        {
          name: "code",
          rule: "slug",
          valueToUse: "code",
        },
      ],
    },
  ],
  forms: {
    read: {
      //TODO fix that this is required even if the vlaues is passed in the registry
      //this should be only a backup in case there's no registry data
      values: [
        //TODO ADD THE ENTITLEMENTS AND LIMITS
        //TO THE UPDATE FORM
        { name: "name" },
        { name: "code" },
        { name: "price" },
        { name: "tax" },
        { name: "discount" },
        { name: "currency" },
        { name: "interval" },
        { name: "features" },
        { name: "entitlements" },
        { name: "limits" },
        ...(productExtras ? [{ name: "allowedAddons" }] : []),
        ...planListNames().map((name) => ({ name })),
        { name: "status" },
        { name: "seqId" },
      ],
    },
    defaultValues: {
      discount: 0,
      paymentMethods: [],
      features: [],
      ...Object.fromEntries(planListNames().map((name) => [name, []])),
    },
    create: {
      values: [
        {
          name: "name",
          label: { en: "Plan name", es: "Nombre del plan" },
          placeholder: { en: "Enter the plan name here", es: "Introduce el nombre del plan aqui" },
          type: "text",
          validation: "text",
        },
        {
          name: "code",
          label: { en: "one word code", es: "codigo de una palabra" },
          placeholder: { en: "Enter the plan code here", es: "Introduce el codigo del plan aqui" },
          type: "text",
          validation: "text",
        },
        {
          name: "price",
          label: { en: "price", es: "precio" },
          placeholder: { en: "Enter the plan price here", es: "Introduce el precio del plan aqui" },
          type: "number",
          validation: "price",
        },
        {
          name: "tax",
          label: { en: "tax %", es: "impuesto %" },
          placeholder: { en: "Enter the plan tax here", es: "Introduce el impuesto del plan aqui" },
          type: "number",
          validation: "number",
        },
        {
          name: "discount",
          label: { en: "discount %", es: "descuento %" },
          placeholder: { en: "Enter the plan discount here", es: "Introduce el descuento del plan aqui" },
          type: "number",
          validation: "number",
        },
        {
          name: "totalPrice",
          label: { en: "Total Price (Auto-calculated)", es: "Precio total (calculado automaticamente)" },
          type: "calculated",
          calculation: "priceWithTaxAndDiscount",
          calculationFields: {
            basePrice: "price",
            tax: "tax",
            discount: "discount",
            currency: "currency",
          },
          validation: "number",
        },
        {
          name: "currency",
          label: { en: "Currency", es: "Moneda" },
          placeholder: { en: "Select the pla currency", es: "Selecciona la moneda del plan" },
          defaultValue: "usd",
          type: "select",
          validation: "text",
          options: [
            { value: "USD", name: "USD" },
            { value: "EUR", name: "EUR" },
            { value: "ARS", name: "ARS" },
          ],
        },
        {
          name: "interval",
          label: { en: "Interval", es: "Intervalo" },
          placeholder: { en: "Select the interval of your plan", es: "Selecciona el intervalo de tu plan" },
          defaultValue: "once",
          type: "select",
          validation: "text",
          options: [
            { value: "once", name: { en: "Once", es: "Una vez" } },
            { value: "unit", name: { en: "Unit", es: "Unidad" } },
            { value: "hour", name: { en: "Hour", es: "Hora" } },
            { value: "month", name: { en: "monthly", es: "mensual" } },
            { value: "year", name: { en: "annual", es: "anual" } },
          ],
        },

        /*{
					name: "discount",
					label: "Discount percentage",
					placeholder: "Enter your discount percentage here",
					type: "number",
					validation: "number",
				},*/
        /*{
					name: "features",
					label: "Package features",
					placeholder: "Enter a single feature here",
					type: "multiValue",
					defaultValue: "",
					validation: "text",
				},*/
      ],
    },

    update: {
      //hasSepareteActivationToggle: true,
      //activationLists: ["paymentMethods"],
      fieldList: [
        {
          name: "features",
          sectionTitle: { en: "Features", es: "Caracteristicas" },
          sectionTitleSingular: { en: "Feature", es: "Caracteristica" },
          hasSepareteActivationToggle: true,
          useDrawerToUpdate: true,
          itemsTable: {
            displayMode: "list",
            allowDisplayModeToggle: true,
            values: [
              { key: "description", value: "description" },
              { key: "status", value: "status" },
              { key: "isActive", value: "isActive" },
              { key: "menu", value: "quickMenu" },
            ],
          },
          values: [
            {
              name: "description",
              label: { en: "Description", es: "Descripcion" },
              placeholder: { en: "Add a description here", es: "Anade una descripcion aqui" },
              type: "text",
              validation: "text",
            },
            {
              name: "status",
              label: { en: "Select a status", es: "Selecciona un estado" },
              type: "select",
              validation: "text",
              options: [
                { value: "highlight", name: { en: "Highlight", es: "Destacar" } },
                { value: "regular", name: { en: "Regular", es: "Regular" } },
                { value: "deEmphasize", name: { en: "De emphasize", es: "Restar enfasis" } },
              ],
            },
          ],
        },
        ...(productExtras?.planLists ?? []),
      ],
      values: [
        {
          name: "status",
          label: { en: "Status", es: "Estado" },
          type: "select",
          validation: "text",
          options: [
            {
              value: "active",
              name: { en: "active", es: "activo" },
            },
            {
              value: "inactive",
              name: { en: "inactive", es: "inactivo" },
            },
            {
              value: "paused",
              name: { en: "paused", es: "pausado" },
            },
          ],
        },
        {
          name: "name",
          label: { en: "Plan name", es: "Nombre del plan" },
          placeholder: { en: "Enter the plan name here", es: "Introduce el nombre del plan aqui" },
          type: "text",
          validation: "text",
          access: {
            update: ["owner"],
          },
        },
        {
          name: "code",
          label: { en: "Plan one word code", es: "Codigo del plan de una palabra" },
          placeholder: { en: "Enter the plan code here", es: "Introduce el codigo del plan aqui" },
          type: "text",
          validation: "letters",
        },
        {
          name: "price",
          label: { en: "Plan price", es: "Precio del plan" },
          placeholder: { en: "Enter the plan price here", es: "Introduce el precio del plan aqui" },
          type: "number",
          validation: "price",
        },
        {
          name: "tax",
          label: { en: "Plan tax %", es: "Impuesto del plan %" },
          placeholder: { en: "Enter the plan tax here", es: "Introduce el impuesto del plan aqui" },
          type: "number",
          validation: "number",
        },
        {
          name: "discount",
          label: { en: "Plan discount %", es: "Descuento del plan %" },
          placeholder: { en: "Enter the plan discount here", es: "Introduce el descuento del plan aqui" },
          type: "number",
          validation: "number",
        },
        {
          name: "totalPrice",
          label: { en: "Total Price (Auto-calculated)", es: "Precio total (calculado automaticamente)" },
          type: "calculated",
          calculation: "priceWithTaxAndDiscount",
          calculationFields: {
            basePrice: "price",
            tax: "tax",
            discount: "discount",
            currency: "currency",
          },
          validation: "number",
        },
        {
          name: "currency",
          label: { en: "Currency", es: "Moneda" },
          placeholder: { en: "Select the pla currency", es: "Selecciona la moneda del plan" },
          type: "select",
          validation: "text",
          options: [
            { value: "USD", name: "USD" },
            { value: "EUR", name: "EUR" },
            { value: "ARS", name: "ARS" },
          ],
        },
        {
          name: "interval",
          label: { en: "Interval", es: "Intervalo" },
          placeholder: { en: "Select the interval of your plan", es: "Selecciona el intervalo de tu plan" },
          type: "searchableSelect",
          validation: "text",
          options: [
            { value: "once", name: { en: "once", es: "una vez" } },
            { value: "day", name: { en: "Day", es: "Dia" } },
            { value: "week", name: { en: "Week", es: "Semana" } },
            { value: "month", name: { en: "Month", es: "Mes" } },
            { value: "year", name: { en: "Year", es: "Ano" } },
            { value: "unlimited", name: { en: "unlimited", es: "ilimitado" } },
          ],
        },
        ...(productExtras
          ? [
              {
                name: "allowedAddons",
                label: { en: "Allowed Addons (Optional)", es: "Complementos permitidos (opcional)" },
                placeholder: { en: "Select which addons can be used with this plan", es: "Selecciona los complementos que se pueden usar con este plan" },
                type: "multiValue",
                validation: "textAllowEmptyString",
              } as const,
            ]
          : []),
        /*{
						name: "paymentMethods",
						label: "Payment Method",
						Placeholder: "Select your payment method",
						type: "multiValue",
						validation: "paymentMethods",
						getOptions: "paymentMethods",
						options: "paymentMethods" [
							{ _id: 0, name: "" },
							{ _id: 1, name: "paypal" },
							{ _id: 22, name: "skrill" },
						]
					},*/

        /*{
                    name: "features",
                    label: "Package features",
                    placeholder: "Enter a single feature here",
                    type: "multiValue",
                    validation: "text",
                },*/
      ],
    },
  },
});

export default plans;
