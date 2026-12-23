import { normalizeEmail } from "@moix197/helpers/src/normalizeEmail";

export interface AccountRow {
    _id: unknown;
    account?: unknown;
}

export interface AccountNormalisationPlan {
    /** Rows equal up to case / surrounding whitespace: need a manual merge. */
    collisions: Array<{ normalized: string; userIds: string[] }>;
    /** Non-colliding rows whose stored account is not normalised. */
    rewrites: Array<{ userId: string; from: string; to: string }>;
}

function groupByNormalisedAccount(rows: AccountRow[]): Map<string, Array<{ userId: string; account: string }>> {
    const groups = new Map<string, Array<{ userId: string; account: string }>>();
    for (const row of rows) {
        if (typeof row.account !== "string") continue;
        const key = normalizeEmail(row.account);
        const group = groups.get(key) ?? [];
        group.push({ userId: String(row._id), account: row.account });
        groups.set(key, group);
    }
    return groups;
}

/** What `normalize-user-accounts` reports (and, with --apply, rewrites). Pure. */
export function planAccountNormalisation(rows: AccountRow[]): AccountNormalisationPlan {
    const plan: AccountNormalisationPlan = { collisions: [], rewrites: [] };
    for (const [normalized, group] of groupByNormalisedAccount(rows)) {
        const [first] = group;
        if (group.length > 1) {
            plan.collisions.push({ normalized, userIds: group.map((g) => g.userId) });
        } else if (first && first.account !== normalized) {
            plan.rewrites.push({ userId: first.userId, from: first.account, to: normalized });
        }
    }
    return plan;
}

/**
 * Report lines for a plan: user ids and normalised addresses only, never the
 * stored (raw) account values.
 */
export function formatAccountNormalisationPlan(plan: AccountNormalisationPlan): string[] {
    return [
        `Collisions (left untouched, resolve by hand): ${plan.collisions.length}`,
        ...plan.collisions.map((c) => `  ${c.normalized}: users ${c.userIds.join(", ")}`),
        `Non-normalised accounts without a collision: ${plan.rewrites.length}`,
        ...plan.rewrites.map((r) => `  ${r.userId} -> "${r.to}"`),
    ];
}
