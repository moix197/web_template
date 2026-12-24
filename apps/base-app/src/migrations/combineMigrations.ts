/** Core's migrations, then the product's. Server-only. */
import type { Migration } from "@moix197/db/server";
import type { ProductMigration, ProductTaskContext } from "@moix197/helpers";

const PRODUCT_ID_PATTERN = /^product-\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * One list for the runner, which remembers each id: a database that ran core's
 * migrations only runs what the product adds. The prefix keeps an id of the
 * product from ever being one core uses, now or in a later version.
 */
export function combineMigrations(
    core: readonly Migration[],
    product: readonly ProductMigration[] = [],
    context: () => ProductTaskContext,
): readonly Migration[] {
    const ids = product.map(({ id }) => id);
    for (const id of ids) {
        if (!PRODUCT_ID_PATTERN.test(id)) throw new Error(`packages/product/server.ts, migration "${id}": the id must look like product-2026-01-31-what-it-does`);
        if (ids.indexOf(id) !== ids.lastIndexOf(id)) throw new Error(`packages/product/server.ts, migration "${id}": the id is used twice`);
    }
    return [...core, ...product.map(({ id, up }) => ({ id, up: () => up(context()) }))];
}
