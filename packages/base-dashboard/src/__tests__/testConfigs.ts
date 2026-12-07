import type { ClientCategoryConfig } from "@moix197/helpers";
import type { DashboardCategoryConfig } from "../types/sections.types";

/** Minimal valid client config for `name`; `overrides` replace top-level keys. */
export function makeClientConfig(
    name: string,
    overrides: Partial<ClientCategoryConfig> = {},
): ClientCategoryConfig {
    return {
        data: { name, singularName: name, pluralName: name },
        ...overrides,
    };
}

/** Minimal valid dashboard-side config for `name`; `overrides` replace top-level keys. */
export function makeDashboardConfig(
    name: string,
    overrides: Partial<DashboardCategoryConfig> = {},
): DashboardCategoryConfig {
    return {
        data: { name, singularName: name, pluralName: name },
        ...overrides,
    };
}
