/** Server side of `productExtras.ts`: what a request may sell extras on, and what a plan stores. */
import { updateItemFromDb } from "@moix197/db/server";
import { idToString } from "@moix197/helpers";
import { UserFacingError } from "@moix197/next-server";
import type { CreateLifecycleDeps } from "@moix197/server-helpers";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { basicModels } from "@/data/models/models";
import { APPLIED_CATEGORIES, productExtras, type ResolvedExtras } from "./productExtras";
import { assertWorkspaceNameAllowed } from "./workspaceSlug";

/** Refuses a plan, expense or add-on for a record of any category the product does not list. */
export function assertExtraParent(category: string, values: Readonly<Record<string, unknown>>, extras: ResolvedExtras | null = productExtras): void {
    if (!APPLIED_CATEGORIES.includes(category)) return;
    const { scope } = values;
    if (typeof scope !== "string" || !extras?.parents.includes(scope)) throw new UserFacingError({ key: "errors.invalidCategory", statusCode: 400 });
}

/** The create routes' validation: the form's rules, then the fixed list of parents and the reserved workspace names. */
export const validateCreateValues: typeof validateValuesFromDataModelAndReturnOnlyValidOnes = (args) => {
    const values = validateValuesFromDataModelAndReturnOnlyValidOnes(args);
    assertExtraParent(args.category, values);
    assertWorkspaceNameAllowed(args.category, values);
    return values;
};

/**
 * Only the first plan sold on a record creates what it includes (`planCreateHooks`).
 * Two sales at the same instant would both find none before them, so each writes
 * to the record first: MongoDB lets one through, the other runs again after it.
 */
export const lockPlanParent: NonNullable<CreateLifecycleDeps["beforeWrite"]> = async ({ category, values, session }) => {
    if (category !== "applied_plans") return;
    assertExtraParent(category, values);
    await updateItemFromDb({
        category: String(values.scope),
        id: idToString(values.scopeId) ?? "",
        data: {},
        customUpdateField: { $currentDate: { updatedAt: true } },
        filterValues: { tenantId: values.tenantId },
        models: basicModels,
        session,
    });
};
