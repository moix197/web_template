import { defineCategoryConfig } from "@moix197/helpers";
const transactions = defineCategoryConfig({
	data: {
		name: "transactions",
		singularName: { en: "Transaction", es: "Transaccion" },
		pluralName: { en: "Transactions", es: "Transacciones" },
		hideFromNav: true,
	},
	itemsTable: {
		values: ["status", "transactionId"],
		indexValueName: "",
	},
	forms: {
		new: [],
		update: {
			// status / transactionId / amount are recorded by the provider capture
			// and webhook paths only (they back invoice and platform-plan payment
			// verification), so they are not client-writable.
			values: [
				{
					name: "paymentMethod",
					label: { en: "Payment Method", es: "Metodo de pago" },
					type: "select",
					validation: "text",
					options: "paymentMethods",
				},
			],
		},
	},
});

export default transactions;
