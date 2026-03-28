import { FaFileInvoiceDollar } from "@react-icons/all-files/fa/FaFileInvoiceDollar";

const invoices = {
    data: {
        name: "invoices",
        singularName: "Invoice",
        pluralName: "Invoices",
        icon: FaFileInvoiceDollar,
        hideFromNav: true,
    },
    access: {
        tenant: {
            create: [], // System-only creation
            read: ["owner", "admin"],
            update: ["owner", "admin"], // Manual status updates only
            delete: [], // No deletion
        },
    },
    itemsTable: {
        values: [
            { key: "ID", value: "seqId", className: "justify-center" },
            { key: "Customer", value: "billToName", className: "col-span-2" },
            { key: "Amount", value: "amountDue", className: "justify-center" },
            {
                key: "Currency",
                value: "currency",
                className: "justify-center",
            },
            {
                key: "Status",
                value: "status",
                type: "badge",
                className: "justify-center",
            },
            {
                key: "Provider",
                value: "provider",
                className: "justify-center",
            },
            { key: "Created", value: "createdAt", className: "col-span-2" },
        ],
    },
    statusColors: {
        pending: "yellow",
        paid: "green",
        unpaid: "gray",
        failed: "red",
        void: "red",
        refunded: "purple",
    },
    forms: {
        create: [], // No manual creation - system only
        read: {
            values: [
                { name: "seqId" },
                { name: "kind" },
                { name: "parentModel" },
                { name: "billToName" },
                { name: "billToEmail" },
                { name: "amountDue" },
                { name: "discount" },
                { name: "currency" },
                { name: "status" },
                { name: "provider" },
                { name: "periodStart" },
                { name: "periodEnd" },
                { name: "notes" },
                { name: "createdAt" },
                { name: "updatedAt" },
            ],
        },
        update: {
            values: [
                {
                    name: "status",
                    label: "Invoice Status",
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "pending", name: "Pending" },
                        { value: "paid", name: "Paid" },
                        { value: "unpaid", name: "Unpaid" },
                        { value: "failed", name: "Failed" },
                        { value: "void", name: "Void" },
                        { value: "refunded", name: "Refunded" },
                    ],
                },
                {
                    name: "notes",
                    label: "Notes",
                    placeholder: "Add notes about this invoice",
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
            related: [
                {
                    name: "transactions",
                    relatedValue: "invoiceId",
                    passedValue: "_id",
                    showAsArrayList: true,
                    label: "Payment Transactions",
                    itemsTable: {
                        values: [
                            { key: "ID", value: "transactionId" },
                            { key: "Amount", value: "amount" },
                            { key: "Status", value: "status", type: "badge" },
                            { key: "Date", value: "createdAt" },
                        ],
                        groupBy: "status",
                        groupOrder: ["pending", "paid", "failed", "refunded"],
                    },
                },
            ],
        },
    },
};

export default invoices;
