/**
 * The choices a form offers and the database accepts, from one list each. A
 * config takes the options and its model takes the values: never type either
 * again there.
 */

/** How often an expense is charged. Saved in expenses, in the expenses put on a sale and in expense templates. */
export const EXPENSE_CADENCE_OPTIONS = [
    { value: "per_unit", name: { en: "Unit", es: "Unidad" } },
    { value: "one_time", name: { en: "Once", es: "Una vez" } },
    { value: "per_hour", name: { en: "Hour", es: "Hora" } },
    { value: "monthly", name: { en: "monthly", es: "mensual" } },
    { value: "annual", name: { en: "annual", es: "anual" } },
] as const;

export const EXPENSE_CADENCES = EXPENSE_CADENCE_OPTIONS.map((option) => option.value);
