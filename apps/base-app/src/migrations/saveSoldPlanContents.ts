import type { Migration } from "@moix197/db/server";
import { PLAN_CONTENTS, SOLD_PLAN_FIELDS } from "@/lib/soldPlanContents";

type Doc = Record<string, unknown>;

/** The slice of the collections the migration needs (injected for tests). */
export interface SoldPlanCollections {
    sales: {
        distinct(field: string, filter: Doc): Promise<unknown[]>;
        updateMany(filter: Doc, update: { $set: Doc }): Promise<{ modifiedCount: number }>;
    };
    plans: { find(filter: Doc, options: { projection: Doc }): { toArray(): Promise<Doc[]> } };
}

const WITHOUT_COPY = { [PLAN_CONTENTS]: { $exists: false } };

/**
 * Gives sales made before the copy existed today's contents of their plan, so
 * that the plan's next change no longer reaches them. What was really sold is
 * not known, and `originalUnknown` says so. A sale whose plan is gone keeps no
 * copy. Only adds the field where it is missing, so a re-run is harmless.
 * System migration over all tenants; each write is pinned to the plan's own.
 * Runtime: two reads and one indexed update per plan that was ever sold.
 */
export function saveSoldPlanContentsMigration(getCollections: () => SoldPlanCollections): Migration {
    return {
        id: "2026-12-24-save-sold-plan-contents",
        up: async () => {
            const { sales, plans } = getCollections();
            const planIds = await sales.distinct("planId", WITHOUT_COPY);
            if (planIds.length === 0) return;
            const projection = { tenantId: 1, ...Object.fromEntries(SOLD_PLAN_FIELDS.map((name) => [name, 1])) };
            let filled = 0;
            for (const { _id, tenantId, ...contents } of await plans.find({ _id: { $in: planIds } }, { projection }).toArray()) {
                const copy = { ...contents, savedAt: new Date(), originalUnknown: true };
                const { modifiedCount } = await sales.updateMany({ tenantId, planId: _id, ...WITHOUT_COPY }, { $set: { [PLAN_CONTENTS]: copy } });
                filled += modifiedCount;
            }
            console.info(`[Migrations] sold plans that got today's contents of their plan (the original is unknown): ${filled}`);
        },
    };
}
