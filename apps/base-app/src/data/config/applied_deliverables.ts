import { FaFileAlt } from "@react-icons/all-files/fa/FaFileAlt";

const applied_deliverables = {
    data: {
        name: "applied_deliverables",
        singularName: "Deliverable",
        pluralName: "Deliverables",
        icon: FaFileAlt,
        hideFromNav: true,
    },

    itemsTable: {
        values: [
            { key: "Deliverable", value: "deliverableName", className: "col-span-2" },
            { key: "Status", value: "status", className: "sm:justify-center" },
            { key: "Sent On", value: "appliedAt", type: "date", className: "sm:justify-center" },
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
                appliedBy: "userTenant._id",
                tenantId: "userTenant.tenantId._id",
                "appliedByDisplay.name": "userTenant.display.name",
                "appliedByDisplay.email": "userTenant.display.email",
            },
            staticValues: {
                status: "draft",
                appliedAt: new Date(),
                scope: "projects",
            },
            fromDbValues: [
                {
                    name: "{scope}",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "scopeId",
                        },
                    ],
                    skipNotFound: false,
                    valuesToUse: [],
                },
                {
                    name: "deliverables",
                    dynamicData: [
                        {
                            key: "_id",
                            value: "deliverableId",
                        },
                    ],
                    valuesToUse: [
                        {
                            key: "deliverableName",
                            value: "name",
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
                rel: "applied_to",
                "from.kind": "applied_deliverables",
            },
            insertedItemValues: {
                "from.id": "_id",
                "to.id": "scopeId",
                "to.kind": "scope",
            },
            userValues: {
                tenantId: "userTenant.tenantId",
            },
        },
    ],

    afterDelete: [
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "from.id": "_id",
                "from.kind": "applied_deliverables",
            },
        },
        {
            type: "deleteItem",
            category: "relationships",
            filter: {
                "to.id": "_id",
                "to.kind": "applied_deliverables",
            },
        },
    ],

    forms: {
        read: {
            values: [
                { name: "scope" },
                { name: "scopeId" },
                { name: "deliverableId" },
                { name: "deliverableName" },
                { name: "content" },
                { name: "status" },
                { name: "appliedByDisplay" },
                { name: "appliedAt" },
            ],
        },
        create: {
            values: [
                {
                    name: "deliverableId",
                    label: "Select Deliverable",
                    type: "searchableSelect",
                    allowAddNew: true,
                    validation: "text",
                    keyToUseAsValue: "_id",
                    keyToDisplay: "name",
                    options: "deliverables",
                    optionsFilter: {
                        key: "status",
                        value: "active",
                    },
                    required: true,
                },
                {
                    name: "deliverableName",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "scopeId",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "scope",
                    type: "hidden",
                    validation: "textAllowEmptyString",
                },
            ],
        },
        update: {
            values: [
                {
                    name: "content",
                    label: "Content",
                    placeholder: "Paste the deliverable content sent to the client",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
                {
                    name: "status",
                    label: "Status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "draft", name: "Draft" },
                        { value: "in_progress", name: "In Progress" },
                        { value: "sent", name: "Sent" },
                        { value: "approved", name: "Approved" },
                        { value: "revision", name: "Revision" },
                    ],
                },
            ],
        },
    },
};

export default applied_deliverables;
