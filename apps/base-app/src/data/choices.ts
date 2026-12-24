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

/**
 * How an add-on is measured. The database takes any text here, because add-ons
 * saved long ago hold other words.
 */
export const ADDON_UNIT_OPTIONS = [
    { value: "once", name: { en: "Once", es: "Una vez" } },
    { value: "unit", name: { en: "Unit", es: "Unidad" } },
    { value: "hour", name: { en: "Hour", es: "Hora" } },
    { value: "month", name: { en: "Monthly", es: "Mensual" } },
    { value: "year", name: { en: "Annual", es: "Anual" } },
] as const;

/** How a plan is charged: per month or year renews, the rest is paid once. */
export const PLAN_INTERVAL_OPTIONS = [
    { value: "once", name: { en: "Once", es: "Una vez" } },
    { value: "unit", name: { en: "Unit", es: "Unidad" } },
    { value: "hour", name: { en: "Hour", es: "Hora" } },
    { value: "month", name: { en: "monthly", es: "mensual" } },
    { value: "year", name: { en: "annual", es: "anual" } },
] as const;

/** A plan that never ends, such as the free one: only offered on an existing plan. */
export const UNLIMITED_PLAN_OPTION = { value: "unlimited", name: { en: "unlimited", es: "ilimitado" } } as const;

export const PLAN_INTERVALS = [...PLAN_INTERVAL_OPTIONS, UNLIMITED_PLAN_OPTION].map((option) => option.value);

/** What a page of a book is; the book viewer reads the same values. */
export const BOOK_PAGE_TYPE_OPTIONS = [
    { value: "page", name: { en: "Page", es: "Página" } },
    { value: "front", name: { en: "Front Cover", es: "Portada" } },
    { value: "frontInner", name: { en: "Front Inner Cover", es: "Contraportada Interior" } },
    { value: "back", name: { en: "Back Cover", es: "Contraportada" } },
] as const;

/** With the two older names of the covers, which the database took before. The form never offered them. */
export const BOOK_PAGE_TYPES = [...BOOK_PAGE_TYPE_OPTIONS.map((option) => option.value), "frontCover", "backCover"];
