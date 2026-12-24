/**
 * What a sale of a plan (`applied_plans`, a one-time invoice, a subscription) keeps of the plan, so a later change
 * of the plan does not change what was sold. Name and prices have fields of
 * their own on the sale. Client-safe.
 */
import { settings } from "@moix197/product";
import type { ConfigKeyValuePath } from "@moix197/helpers";
import { planListNames } from "./productExtras";

/** The sale's field with the copy. `savedAt` says when it was made; `originalUnknown` that it was filled in after the sale. */
export const PLAN_CONTENTS = "planContents";

/** What the product adds to plans: its lists and its own fields. */
export const ADDED_PLAN_FIELDS: readonly string[] = [...planListNames(), ...(settings.categoryChanges?.plans?.addFields ?? []).map(({ name }) => name)];

/** What a plan includes: core's fields, the lists and the fields the product adds. The rest of the plan is not copied. */
export const SOLD_PLAN_FIELDS: readonly string[] = [
    "desc", "features", "entitlements", "limits", "interval", "intervalCount", "allowedAddons",
    ...ADDED_PLAN_FIELDS,
];

/** The copy for a sale that code makes (a checkout, a subscription). Fields the plan does not have are left out. */
export function copyPlanContents(plan: object): Record<string, unknown> & { savedAt: Date } {
    const values = Object.entries(plan).filter(([name, value]) => SOLD_PLAN_FIELDS.includes(name) && value !== undefined && value !== null);
    return { ...Object.fromEntries(values), savedAt: new Date() };
}

/** For the sale's lookup of the plan. */
export const planContentsValues: readonly ConfigKeyValuePath[] = SOLD_PLAN_FIELDS.map((name) => ({ key: `${PLAN_CONTENTS}.${name}`, value: name }));
