import { getNestedValue } from "@moix197/helpers";
import type { CustomActionShowWhen } from "@moix197/helpers";

export function shouldShowAction(
    item: unknown,
    action: { readonly showWhen?: CustomActionShowWhen },
): boolean {
    if (!action.showWhen) return true;
    const fieldValue = getNestedValue(item, action.showWhen.field);
    if (action.showWhen.equals !== undefined) return fieldValue === action.showWhen.equals;
    if (Array.isArray(action.showWhen.in)) return action.showWhen.in.includes(fieldValue);
    if (action.showWhen.notEquals !== undefined) return fieldValue !== action.showWhen.notEquals;
    return true;
}
