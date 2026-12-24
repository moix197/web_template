import { defineCategoryConfig } from "@moix197/helpers";
const expensesModels = defineCategoryConfig({
    data: {
        name: "expensesModel",
        singularName: { en: "Expense model", es: "Modelo de gasto" },
        pluralName: { en: "Expenses models", es: "Modelos de gastos" },
    },
    itemsTable: {
        values: [{}],
    },
});

export default expensesModels;
