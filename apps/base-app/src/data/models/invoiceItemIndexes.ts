/**
 * One-time invoices: a record of the app (a repair, a booking) is paid once,
 * whoever pays, so it has one invoice. A plan is sold to many customers, so it
 * has one invoice per customer. MongoDB has no "not equal" in a partial index:
 * every other kind of item sorts before or after "Plan".
 * Used by the Invoice model and by the migration from the index of 1.0.0.
 */
export const ITEM_INVOICE_KEYS = { tenantId: 1, kind: 1, parentModel: 1, parent_id: 1 } as const;
export const PLAN_INVOICE_KEYS = { ...ITEM_INVOICE_KEYS, payerCustomerId: 1 } as const;

export const PLAN_INVOICE_FILTER = { kind: "one_time", parentModel: "Plan" };
/** The name of the index of 1.0.0: an app still on that version cannot build its own again. */
export const PLAN_INVOICE_INDEX_NAME = "tenantId_1_kind_1_parentModel_1_parent_id_1";

export const OTHER_ITEM_INVOICE_INDEXES = [
    { name: "one_invoice_per_item_before_plan", partialFilterExpression: { kind: "one_time", parentModel: { $lt: "Plan" } } },
    { name: "one_invoice_per_item_after_plan", partialFilterExpression: { kind: "one_time", parentModel: { $gt: "Plan" } } },
];
