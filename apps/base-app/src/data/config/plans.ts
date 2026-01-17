import { FaArchive } from "@react-icons/all-files/fa/FaArchive";

const plans = {
    data: {
        name: "plans",
        singularName: "Plan",
        pluralName: "Plans",
        icon: FaArchive,
        scope: "all",
    },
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
            { key: "name", value: "name", className: "col-span-2" },
            { key: "price", value: "price", className: "justify-center" },
            {
                key: "Live",
                type: "isActive",
                value: "isActive",
                className: "justify-center !col-span-1",
            },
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
                { name: "allowedAddons" },
                { name: "status" },
                { name: "seqId" },
            ],
        },
        defaultValues: {
            isActive: false,
            discount: 0,
            paymentMethods: [],
            features: [],
        },
        create: {
            values: [
                {
                    name: "name",
                    label: "Plan name",
                    placeholder: "Enter the plan	 name here",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "code",
                    label: "one word code",
                    placeholder: "Enter the plan code here",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "price",
                    label: "price",
                    placeholder: "Enter the plan price here",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "tax",
                    label: "tax %",
                    placeholder: "Enter the plan tax here",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "discount",
                    label: "discount %",
                    placeholder: "Enter the plan discount here",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "totalPrice",
                    label: "Total Price (Auto-calculated)",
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
                    label: "Currency",
                    placeholder: "Select the pla currency",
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
                    label: "Interval",
                    placeholder: "Select the interval of your plan",
                    defaultValue: "once",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "once", name: "Once" },
                        { value: "unit", name: "Unit" },
                        { value: "hour", name: "Hour" },
                        { value: "month", name: "monthly" },
                        { value: "year", name: "annual" },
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
            arrayList: [
                {
                    name: "features",
                    sectionTitle: "Features",
                    sectionTitleSingular: "Feature",
                    hasSepareteActivationToggle: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            { key: "description", value: "description" },
                            { key: "status", value: "status" },
                            { key: "isActive", value: "isActive" },
                            { key: "menu", value: "quickMenu" },
                        ],
                    },
                    /*newItem: {
						isActive: false,
						description: "My description",
						status: "Regular",
					},*/
                    values: [
                        {
                            name: "description",
                            label: "Description",
                            placeholder: "Add a description here",
                            type: "text",
                            validation: "text",
                        },
                        {
                            name: "status",
                            label: "Select a status",
                            type: "select",
                            validation: "text",
                            options: [
                                { value: "highlight", name: "Highlight" },
                                { value: "regular", name: "Regular" },
                                { value: "deEmphasize", name: "De emphasize" },
                            ],
                        },
                    ],
                },
            ],
            values: [
                {
                    name: "status",
                    label: "Status",
                    type: "select",
                    validation: "text",
                    options: [
                        {
                            value: "active",
                            name: "active",
                        },
                        {
                            value: "inactive",
                            name: "inactive",
                        },
                        {
                            value: "paused",
                            name: "paused",
                        },
                    ],
                },
                {
                    name: "name",
                    label: "Plan name",
                    placeholder: "Enter the plan name here",
                    type: "text",
                    validation: "text",
                    access: {
                        update: ["user", "owner"],
                    },
                },
                {
                    name: "code",
                    label: "Plan one word code",
                    placeholder: "Enter the plan code here",
                    type: "text",
                    validation: "letters",
                },
                {
                    name: "price",
                    label: "Plan price",
                    placeholder: "Enter the plan price here",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "tax",
                    label: "Plan tax %",
                    placeholder: "Enter the plan tax here",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "discount",
                    label: "Plan discount %",
                    placeholder: "Enter the plan discount here",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "totalPrice",
                    label: "Total Price (Auto-calculated)",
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
                    label: "Currency",
                    placeholder: "Select the pla currency",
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
                    label: "Interval",
                    placeholder: "Select the interval of your plan",
                    type: "searchableSelect",
                    validation: "text",
                    options: [
                        { value: "once", name: "once" },
                        { value: "day", name: "Day" },
                        { value: "week", name: "Week" },
                        { value: "month", name: "Month" },
                        { value: "year", name: "Year" },
                        { value: "unlimited", name: "unlimited" },
                    ],
                },
                {
                    name: "allowedAddons",
                    label: "Allowed Addons (Optional)",
                    placeholder:
                        "Select which addons can be used with this plan",
                    type: "multiValue",
                    validation: "textAllowEmptyString",
                },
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
};

export default plans;
