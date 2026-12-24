import { FaFileInvoiceDollar } from "@react-icons/all-files/fa/FaFileInvoiceDollar";
import { INVOICE_USER_TRANSITIONS, defineCategoryConfig } from "@moix197/helpers";

const invoices = defineCategoryConfig({
    data: {
        name: "invoices",
        singularName: { en: "Invoice", es: "Factura" },
        pluralName: { en: "Invoices", es: "Facturas" },
        icon: FaFileInvoiceDollar,
        hideFromNav: true,
        privateFields: ["planName", "planContents"],
    },
    // An issued invoice is kept: void it instead.
    preventDelete: true,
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
                    label: { en: "Invoice Status", es: "Estado de la factura" },
                    type: "select",
                    validation: "text",
                    allowedTransitions: INVOICE_USER_TRANSITIONS,
                    options: [
                        { value: "pending", name: { en: "Pending", es: "Pendiente" } },
                        { value: "paid", name: { en: "Paid", es: "Pagada" } },
                        { value: "unpaid", name: { en: "Unpaid", es: "Sin pagar" } },
                        { value: "failed", name: { en: "Failed", es: "Fallida" } },
                        { value: "void", name: { en: "Void", es: "Anulada" } },
                        { value: "refunded", name: { en: "Refunded", es: "Reembolsada" } },
                    ],
                },
                {
                    name: "notes",
                    label: { en: "Notes", es: "Notas" },
                    placeholder: { en: "Add notes about this invoice", es: "Anade notas sobre esta factura" },
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
            beforeUpdate: [
                // Payment-integrity gate (single + bulk update both run it via
                // updateItemForCaller). Only tenant-issued one-time customer
                // invoices match the lookup, so platform/subscription invoices
                // (and anything linked to a subscription) can't change status by
                // hand at all; for the rest only INVOICE_USER_TRANSITIONS apply.
                // Must stay first so no other hook runs for an illegal change.
                {
                    type: "validateStatusTransition",
                    triggerFields: ["status"],
                    category: "invoices",
                    field: "status",
                    lookupFilter: {
                        _id: "_id",
                        tenantId: "tenantId",
                        kind: "one_time",
                        subscriptionId: null,
                        parentModel: { $nin: ["Subscription", "Tenant"] },
                    },
                    allowedTransitions: INVOICE_USER_TRANSITIONS,
                    errorMessage: "This invoice status change is not allowed.",
                },
            ],
            related: [
                {
                    name: "transactions",
                    relatedValue: "invoiceId",
                    passedValue: "_id",
                    showAsArrayList: true,
                    label: { en: "Payment Transactions", es: "Transacciones de pago" },
                    itemsTable: {
                        values: [
                            { key: "ID", value: "transactionId" },
                            { key: "Amount", value: "amount" },
                            { key: "Currency", value: "currency" },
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
});

export default invoices;
