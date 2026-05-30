const transactions = {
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
			values: [
				{
					name: "status",
					label: { en: "Select the status", es: "Selecciona el estado" },
					type: "select",
					validation: "text",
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
					name: "transactionId",
					label: { en: "transaction id", es: "id de transaccion" },
					placeholder: { en: "Enter your transaction id here", es: "Introduce el id de la transaccion aqui" },
					type: "text",
					validation: "textAllowEmptyString",
				},
				{
					name: "amount",
					label: { en: "amount", es: "monto" },
					placeholder: { en: "Enter the transaction amount here", es: "Introduce el monto de la transaccion aqui" },
					type: "number",
					validation: "price",
				},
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
};

export default transactions;
