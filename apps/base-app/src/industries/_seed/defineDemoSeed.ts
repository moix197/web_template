/**
 * Demo seed contract shared by `new:industry` (which writes
 * `industries/<key>/seed/demo.ts`) and `seed:demo` (which loads it into one
 * workspace). Type-only plus an identity helper: it imports nothing, and no
 * industry entry may import a seed file (the registry import-graph guard).
 */

/** Field values of a seeded row. `tenantId` is always the target workspace's, never the seed's. */
export type DemoSeedData = Readonly<Record<string, unknown>> & { readonly tenantId?: never };

export interface DemoSeedItem {
    /** Category key (a generated category of the industry, e.g. `acme_items`). */
    readonly category: string;
    /** Natural key: the data fields that identify the row (idempotency lookup with the workspace `tenantId`). */
    readonly matchOn: readonly string[];
    /** Label other items point to with `refs`. Unique within the seed. */
    readonly ref?: string;
    /** Field name -> `ref` label of an EARLIER item; the field receives that item's id. */
    readonly refs?: Readonly<Record<string, string>>;
    readonly data: DemoSeedData;
}

export interface DemoSeed {
    /** Loaded in order, so a `refs` target always comes first. */
    readonly items: readonly DemoSeedItem[];
}

export function defineDemoSeed<const T extends DemoSeed>(seed: T): T {
    return seed;
}
