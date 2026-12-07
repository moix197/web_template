// Pure report for scripts/find-duplicate-scheduled-subscriptions.ts: the
// Subscription model's partial unique index (tenantId, parent_id | status
// "scheduled") cannot build while a tenant+parent has several scheduled rows.

export interface ScheduledSubscriptionRow {
    _id: { toString(): string } | string;
    tenantId: { toString(): string } | string;
    parent_id: { toString(): string } | string;
    planName?: string;
    createdAt?: Date | string;
}

export interface DuplicateScheduledGroup {
    tenantId: string;
    parentId: string;
    subscriptionIds: string[];
}

/** Groups of more than one scheduled row per tenantId + parent_id. */
export function findDuplicateScheduledSubscriptions(
    rows: readonly ScheduledSubscriptionRow[],
): DuplicateScheduledGroup[] {
    const groups = new Map<string, DuplicateScheduledGroup>();
    for (const row of rows) {
        const tenantId = String(row.tenantId);
        const parentId = String(row.parent_id);
        const key = `${tenantId}:${parentId}`;
        const group = groups.get(key) ?? { tenantId, parentId, subscriptionIds: [] };
        group.subscriptionIds.push(String(row._id));
        groups.set(key, group);
    }
    return [...groups.values()].filter((group) => group.subscriptionIds.length > 1);
}

/** Report lines: ids only. */
export function formatDuplicateScheduledReport(groups: readonly DuplicateScheduledGroup[]): string[] {
    if (groups.length === 0) return ["No duplicate scheduled subscriptions: the unique index can build."];
    return [
        `${groups.length} tenant(s) with duplicate scheduled subscriptions (keep one per tenant, cancel or delete the rest by hand):`,
        ...groups.map((g) => `  tenant ${g.tenantId} parent ${g.parentId}: ${g.subscriptionIds.join(", ")}`),
    ];
}
