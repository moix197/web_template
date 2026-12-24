import type { Migration } from "@moix197/db/server";

type Doc = Record<string, unknown>;

/** The slice of the tenants collection the migration needs. */
export interface TenantSlugCollection {
    find(filter: Doc, options: { projection: Doc }): { toArray(): Promise<Doc[]> };
    updateOne(filter: Doc, update: { $set: { slug: string } }): Promise<unknown>;
}

/** Fixed here: a shipped migration never changes with the list in `dashboardRoutes.ts`. */
const RESERVED = ["workspaces", "acceptinvite", "settings", "profile"];

async function freeSlug(tenants: TenantSlugCollection, slug: string): Promise<string> {
    for (let number = 1; ; number += 1) {
        const candidate = `${slug}-${number}`;
        const taken = await tenants.find({ slug: candidate }, { projection: { _id: 1 } }).toArray();
        if (taken.length === 0) return candidate;
    }
}

/**
 * Workspaces created before these names were reserved have an address the app
 * answers itself, so they could not be opened: "settings" becomes "settings-1".
 * Name and data stay. At most four rows (slugs are unique); a re-run finds none.
 */
export function moveReservedWorkspaceSlugsMigration(getTenants: () => TenantSlugCollection): Migration {
    return {
        id: "2026-12-24-move-reserved-workspace-addresses",
        up: async () => {
            const tenants = getTenants();
            const rows = await tenants.find({ slug: { $in: RESERVED }, isSystem: { $ne: true } }, { projection: { slug: 1 } }).toArray();
            for (const { _id, slug } of rows) {
                const moved = await freeSlug(tenants, String(slug));
                await tenants.updateOne({ _id, slug }, { $set: { slug: moved } });
                console.info(`[Migrations] workspace ${String(_id)} moved from /dashboard/${String(slug)} to /dashboard/${moved}`);
            }
        },
    };
}
