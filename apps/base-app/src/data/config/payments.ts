import { defineCategoryConfig } from "@moix197/helpers";
const payments = defineCategoryConfig({
    data: {
        name: "payments",
        singularName: { en: "Payment", es: "Pago" },
        pluralName: { en: "Payments", es: "Pagos" },
        hideFromNav: true,
    },
    itemsTable: {
        values: ["name", "totalAmount"],
        indexValueName: "",
    },
    forms: {
        create: {
            values: [],
        },
        update: {
            related: [
                {
                    name: "transactions",
                    relatedValue: "paymentId",
                    passedValue: "_id",
                    showAsArrayList: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: ["transactionId", "amount", "status"],
                    },
                    /*newItem: {
							amount: "0",
							paymentMethod: null,
							status: "pending",
							transactionId: "0f",
						},*/
                },
            ],

            /*arrayList: [
					{
						name: "transactions",
						sectionTitle: "Transactions",
						itemsTable: {
							values: ["transactionId", "amount", "paymentMethod"],
							indexValueName: "transaction",
						},
						newItem: {
							title: "My Title",
							type: "page",
							content: "New Page content",
						},
					},
				],*/

            values: [
                {
                    name: "totalAmount",
                    label: { en: "total Amount", es: "Monto total" },
                    placeholder: { en: "Enter the final Amount", es: "Introduce el monto final" },
                    type: "text",
                    validation: "price",
                },
                {
                    name: "parts",
                    label: { en: "Divide the payment in parts", es: "Divide el pago en partes" },
                    placeholder: { en: "Enter the number of parts here", es: "Introduce el numero de partes aqui" },
                    type: "number",
                    validation: "number",
                },
                {
                    name: "status",
                    label: { en: "Select the status", es: "Selecciona el estado" },
                    type: "select",
                    validation: "text",
                    options: [
                        { value: "pending", name: { en: "Pending", es: "Pendiente" } },
                        { value: "paid", name: { en: "Paid", es: "Pagado" } },
                        { value: "unpaid", name: { en: "Unpaid", es: "Sin pagar" } },
                        { value: "failed", name: { en: "Failed", es: "Fallido" } },
                        { value: "void", name: { en: "Void", es: "Anulado" } },
                        { value: "refunded", name: { en: "Refunded", es: "Reembolsado" } },
                    ],
                },
                {
                    name: "discount",
                    label: { en: "Discount", es: "Descuento" },
                    placeholder: { en: "Enter your discount percentage here", es: "Introduce tu porcentaje de descuento aqui" },
                    type: "number",
                    validation: "price",
                },
                {
                    name: "notes",
                    label: { en: "Payment notes", es: "Notas del pago" },
                    placeholder: { en: "Enter your payment notes here", es: "Introduce las notas del pago aqui" },
                    type: "textarea",
                    validation: "textAllowEmptyString",
                },
            ],
        },
    },
});

export default payments;
