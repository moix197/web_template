import type { Migration } from "@moix197/db/server";
import {
    ITEM_INVOICE_KEYS,
    OTHER_ITEM_INVOICE_INDEXES,
    PLAN_INVOICE_INDEX_NAME,
    PLAN_INVOICE_KEYS,
    PLAN_INVOICE_FILTER,
} from "@/data/models/invoiceItemIndexes";

/** The slice of the invoices collection the migration needs. */
export interface InvoiceIndexCollection {
    indexes(): Promise<{ name?: string; key: object }[]>;
    createIndex(
        keys: typeof ITEM_INVOICE_KEYS | typeof PLAN_INVOICE_KEYS,
        options: { name: string; unique: true; partialFilterExpression: Record<string, unknown> },
    ): Promise<unknown>;
    dropIndex(name: string): Promise<unknown>;
}

const GUARD_NAME = "plan_invoice_migration_guard";

/**
 * Replaces the index of version 1.0.0 that allowed one invoice per item: one
 * customer buying a plan kept every other customer of the workspace from
 * buying it. Now a plan has one invoice per customer; any other item keeps one.
 * The name stays (see `invoiceItemIndexes`), so between the drop and the build a
 * temporary guard index refuses a second invoice; its filter differs because
 * MongoDB refuses two equal ones. Changes no invoice; every step can be repeated.
 * System migration over all tenants, like every index change.
 * Runtime: four index builds over `invoices`.
 */
export function planInvoiceIndexMigration(getCollection: () => InvoiceIndexCollection): Migration {
    return {
        id: "2026-12-25-plan-invoice-per-customer",
        up: async () => {
            const collection = getCollection();
            for (const { name, partialFilterExpression } of OTHER_ITEM_INVOICE_INDEXES) {
                await collection.createIndex(ITEM_INVOICE_KEYS, { name, unique: true, partialFilterExpression });
            }
            await collection.createIndex(PLAN_INVOICE_KEYS, {
                name: GUARD_NAME,
                unique: true,
                partialFilterExpression: { ...PLAN_INVOICE_FILTER, payerCustomerId: { $exists: true } },
            });
            const stored = (await collection.indexes()).find(({ name }) => name === PLAN_INVOICE_INDEX_NAME);
            if (stored && !("payerCustomerId" in stored.key)) await collection.dropIndex(PLAN_INVOICE_INDEX_NAME);
            await collection.createIndex(PLAN_INVOICE_KEYS, {
                name: PLAN_INVOICE_INDEX_NAME,
                unique: true,
                partialFilterExpression: PLAN_INVOICE_FILTER,
            });
            await collection.dropIndex(GUARD_NAME);
        },
    };
}
