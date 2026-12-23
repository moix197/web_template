"use client";

import { createContext } from "react";
import { readProperty } from "@moix197/helpers";
import type {
    DashboardFilters,
    DashboardItem,
    UserTenantRow,
} from "../types/dashboard.types";

/** One list the server already read: what a fetch with the same arguments would have returned. */
export type SeededList = {
    /** Category name; `system.<name>` for a global list. */
    category: string;
    filters?: DashboardFilters | null;
    rows: DashboardItem[];
};

/**
 * Data `DashboardDataContainer` starts with, so the first render already has
 * content. It belongs to one user in one tenant and is ignored for any other.
 */
export type DashboardSeed = {
    userId: string;
    tenantId: string;
    lists: readonly SeededList[];
};

/** Read once, when `DashboardDataContainer` mounts. */
export const DashboardSeedContext = createContext<DashboardSeed | null>(null);

/** The seeded lists, or none when the seed is for another user or tenant. */
export function seededListsFor(
    seed: DashboardSeed | null,
    userId: string | undefined,
    tenantId: string | undefined,
): readonly SeededList[] {
    if (!seed || seed.userId !== userId || seed.tenantId !== tenantId) return [];
    return seed.lists;
}

/** The user's own membership among the seeded lists. */
export function findSeededUserTenant(
    lists: readonly SeededList[],
    userId: string | undefined,
): UserTenantRow | null {
    const own = lists.find(
        ({ category, filters }) =>
            category === "userTenants" && !!userId && readProperty(filters, "userId") === userId,
    );
    // Same declared row type as `fetchActiveUserTenant` gives this list.
    return (own?.rows[0] as UserTenantRow | undefined) ?? null;
}
