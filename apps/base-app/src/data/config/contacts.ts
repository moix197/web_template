import { FaUserFriends } from "@react-icons/all-files/fa/FaUserFriends";
//TODO IMPORTANT
//PROPAGATE ANY EMAIL CHANGE TO DOCUMENTS
//THAT MAY BE REFERENCING THIS EMAIL.

const contacts = {
    data: {
        name: "contacts",
        singularName: "contact",
        pluralName: "contacts",
        icon: FaUserFriends,
    },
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
                value: "displayName",
            },
            {
                key: "email",
                value: "email",
                className: "!col-span-3",
            },
            {
                key: "Type",
                value: "kind",
                className: "sm:justify-center",
            },
            {
                key: "Live",
                type: "isActive",
                value: "isActive",
                className: "!col-span-1 sm:justify-center",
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
                { name: "isActive" },
            ],
        },
        create: {
            values: [
                {
                    name: "displayName",
                    label: "Name",
                    placeholder: "Enter the customer name here",
                    type: "text",
                    validation: "text",
                },
                {
                    name: "email",
                    label: "Email",
                    placeholder: "Enter the customer email here",
                    type: "text",
                    validation: "email",
                },
                {
                    name: "kind",
                    label: "Type",
                    type: "searchableSelect",
                    defaultValue: "person",
                    validation: "text",
                    options: [
                        { value: "person", name: "person" },
                        { value: "organization", name: "organization" },
                    ],
                },
                {
                    name: "defaultCurrency",
                    label: "Default currency",
                    type: "searchableSelect",
                    validation: "text",
                    defaultValue: "USD",
                    options: [
                        { value: "USD", name: "USD" },
                        { value: "ARS", name: "ARS" },
                    ],
                },
                {
                    name: "roles",
                    label: "Roles",
                    type: "multiSearchableSelect",
                    validation: "text",
                    options: [
                        { value: "lead", name: "lead" },
                        { value: "customer", name: "customer" },
                        { value: "vendor", name: "vendor" },
                        { value: "partner", name: "partner" },
                    ],
                },
            ],
        },
        update: {
            values: [
                {
                    name: "isActive",
                    statusLabels: ["active", "inactive"],
                    type: "updateToggle",
                    validation: "boolean",
                },
                {
                    name: "displayName",
                    label: "Name",
                    placeholder: "Enter the customer name here",
                    type: "text",
                    validation: "letters",
                },
                {
                    name: "email",
                    label: "Email",
                    placeholder: "Enter the customer email here",
                    type: "text",
                    validation: "email",
                },
                {
                    name: "kind",
                    label: "Type",
                    type: "searchableSelect",
                    validation: "text",
                    options: [
                        { value: "person", name: "person" },
                        { value: "organization", name: "organization" },
                    ],
                },
                {
                    name: "defaultCurrency",
                    label: "Default currency",
                    type: "searchableSelect",
                    validation: "text",
                    options: [
                        { value: "USD", name: "USD" },
                        { value: "ARS", name: "ARS" },
                    ],
                },
                {
                    name: "roles",
                    label: "Roles",
                    type: "multiSearchableSelect",
                    validation: "text",
                    options: [
                        { value: "lead", name: "lead" },
                        { value: "customer", name: "customer" },
                        { value: "vendor", name: "vendor" },
                        { value: "partner", name: "partner" },
                    ],
                },
            ],
        },
    },
};

export default contacts;
