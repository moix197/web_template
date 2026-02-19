import { GiPayMoney } from "@react-icons/all-files/gi/GiPayMoney";

const expenses = {
    data: {
        name: "expenses",
        singularName: "expense",
        pluralName: "expenses",
        icon: GiPayMoney,
    },
    postCreationBehavior: {
        action: "redirect",
        delay: 5000, // 3-second countdown
        showToast: true,
        clearForm: true,
    },
    itemsTable: {
        values: [
            { key: "title", value: "title", className: "!col-span-4" },
            {
                key: "amount",
                value: "amount",
                className: "!col-span-1 justify-center",
            },
            {
                key: "quantity",
                value: "quantity",
                className: "!col-span-1 justify-center",
            },
            { key: "status", value: "status", type: "badge" },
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
                    label: "title",
                    placeholder: "Enter your expense title here",
                    type: "text",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "amount",
                    label: "amount",
                    placeholder: "Enter your amount here",
                    type: "number",
                    validation: "price",
                },
                {
                    name: "cadence",
                    label: "charged metric",
                    type: "select",
                    validation: "text",
                    defaultValue: "per_unit",
                    options: [
                        { value: "once", name: "Once" },
                        { value: "unit", name: "Unit" },
                        { value: "hour", name: "Hour" },
                        { value: "month", name: "monthly" },
                        { value: "year", name: "annual" },
                    ],
                },
                {
                    name: "quantity",
                    label: "quantity",
                    placeholder: "Enter your expense quantity here",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "currency",
                    label: "CurreNcy",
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
                    label: "Category",
                    placeholder: "enter your category here",
                    type: "select",
                    defaultValue: "others",
                    validation: "text",
                    options: [
                        { value: "marketing", name: "marketing" },
                        { value: "resources", name: "resources" },
                        { value: "others", name: "others" },
                    ],
                },
                {
                    name: "vendor",
                    label: "vendor",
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
                    label: "Apply expense to month",
                    type: "date",
                    validation: "date",
                },
            ],
        },
        update: {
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
            values: [
                {
                    name: "title",
                    label: "title",
                    placeholder: "Enter your expense title here",
                    type: "text",
                    validation: "letters",
                },
                {
                    name: "amount",
                    label: "amount",
                    placeholder: "Enter your amount here",
                    type: "number",
                    validation: "price",
                },
                {
                    name: "cadence",
                    label: "charged metric",
                    type: "select",
                    validation: "text",
                    defaultValue: "per_unit",
                    options: [
                        { value: "per_unit", name: "Unit" },
                        { value: "one_time", name: "Once" },
                        { value: "per_hour", name: "Hour" },
                        { value: "monthly", name: "monthly" },
                        { value: "annual", name: "annual" },
                    ],
                },
                {
                    name: "quantity",
                    label: "quantity",
                    placeholder: "Enter your expense quantity here",
                    type: "number",
                    validation: "number",
                },
                {
                    name: "currency",
                    label: "CurreNcy",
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
                    label: "Category",
                    placeholder: "enter your category here",
                    type: "select",
                    defaultValue: "others",
                    validation: "text",
                    options: [
                        { value: "marketing", name: "marketing" },
                        { value: "resources", name: "resources" },
                        { value: "others", name: "others" },
                    ],
                },
                {
                    name: "vendor",
                    label: "vendor",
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
                    label: "Apply expense to month",
                    type: "date",
                    validation: "date",
                },
            ],
        },
    },
};

export default expenses;
