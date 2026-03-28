import { getNestedValue } from "@moix197/helpers";

export function shouldShowAction(item: any, action: any): boolean {
    if (!action.showWhen) return true;
    const fieldValue = getNestedValue(item, action.showWhen.field);
    if (action.showWhen.equals !== undefined) return fieldValue === action.showWhen.equals;
    if (Array.isArray(action.showWhen.in)) return action.showWhen.in.includes(fieldValue);
    if (action.showWhen.notEquals !== undefined) return fieldValue !== action.showWhen.notEquals;
    return true;
}
