import type { CategoryConfig, CategoryDataDef } from "@moix197/helpers";

/** Top-level overrides; `data` entries are merged over the defaults. */
export type CategoryConfigOverrides = Omit<Partial<CategoryConfig>, "data"> & {
    readonly data?: Partial<CategoryDataDef>;
};

/** Minimal valid category config for `name`. */
export function makeCategoryConfig(name: string, overrides: CategoryConfigOverrides = {}): CategoryConfig {
    const { data, ...rest } = overrides;
    return { ...rest, data: { name, singularName: name, pluralName: name, ...data } };
}
