import { defineCategoryConfig } from "@moix197/helpers";
const transactions = defineCategoryConfig({
	data: {
		name: "transactions",
		singularName: { en: "Transaction", es: "Transaccion" },
		pluralName: { en: "Transactions", es: "Transacciones" },
		hideFromNav: true,
		// Not readable, and so not to be guessed with a filter either.
		privateFields: ["payerEmail", "payerCustomerId", "paymentMethodId", "meta", "recheck"],
	},
	// Payment records are kept (the model refuses deletes too, see lib/keptRecords).
	preventDelete: true,
	itemsTable: {
		values: ["status", "transactionId"],
		indexValueName: "",
	},
	forms: {
		new: [],
		// What the payments of an invoice show. Never meta (the provider's raw answer),
		// the payer's address or the stored payment method. invoiceId has to be here:
		// a filter on a field that cannot be read is ignored, and would list every payment.
		read: {
			values: [
				{ name: "invoiceId" },
				{ name: "transactionId" },
				{ name: "status" },
				{ name: "amount" },
				{ name: "currency" },
				{ name: "provider" },
				{ name: "createdAt" },
			],
		},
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
