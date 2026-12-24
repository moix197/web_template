/** Server side of `productExtras.ts`: what a request may sell extras on, and what a plan stores. */
import { UserFacingError } from "@moix197/next-server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { APPLIED_CATEGORIES, productExtras, type ResolvedExtras } from "./productExtras";

/** Refuses a plan, expense or add-on for a record of any category the product does not list. */
export function assertExtraParent(category: string, values: Readonly<Record<string, unknown>>, extras: ResolvedExtras | null = productExtras): void {
    if (!APPLIED_CATEGORIES.includes(category)) return;
    const { scope } = values;
    if (typeof scope !== "string" || !extras?.parents.includes(scope)) throw new UserFacingError({ key: "errors.invalidCategory", statusCode: 400 });
}

/** The create routes' validation: the form's rules, then the fixed list of parents. */
export const validateCreateValues: typeof validateValuesFromDataModelAndReturnOnlyValidOnes = (args) => {
    const values = validateValuesFromDataModelAndReturnOnlyValidOnes(args);
    assertExtraParent(args.category, values);
    return values;
};
