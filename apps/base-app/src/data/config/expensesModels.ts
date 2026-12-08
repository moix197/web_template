import { defineCategoryConfig } from "@moix197/helpers";
const expensesModels = defineCategoryConfig({
    data: {
        name: "expensesModel",
        singularName: { en: "expense model", es: "modelo de gasto" },
        pluralName: { en: "expenses models", es: "modelos de gastos" },
    },
    itemsTable: {
        values: [{}],
    },
});

export default expensesModels;
