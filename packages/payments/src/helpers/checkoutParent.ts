/**
 * What a one-time checkout invoice may be "for" (its `parentModel`).
 *
 * The checkout route bills the caller's own tenant records only. Platform
 * billing (`Subscription`, `Tenant`) is never a valid checkout parent: those
 * invoices are issued by the SYSTEM tenant from verified provider webhooks.
 *
 * @package @moix197/payments
 */

import { isObjectIdString } from "@moix197/helpers";

/** Allowed checkout parent models -> the tenant-scoped category that holds them. */
export const CHECKOUT_PARENT_CATEGORIES = {
    Plan: "plans",
    Project: "projects",
} as const;

export type CheckoutParentModel = keyof typeof CHECKOUT_PARENT_CATEGORIES;

export interface CheckoutParent {
    parentModel: CheckoutParentModel;
    parentId: string;
    category: (typeof CHECKOUT_PARENT_CATEGORIES)[CheckoutParentModel];
}

export function isCheckoutParentModel(value: unknown): value is CheckoutParentModel {
    return (
        typeof value === "string" &&
        Object.prototype.hasOwnProperty.call(CHECKOUT_PARENT_CATEGORIES, value)
    );
}

/**
 * Validate the client-supplied checkout target. `parentModel` defaults to
 * `Plan` and must be allowlisted; `parentId` must be an ObjectId string
 * (defaults to `planId` for `Plan`, and must equal it, so the invoice is
 * always for the plan actually being charged). Returns null when invalid.
 */
export function resolveCheckoutParent(params: {
    parentModel?: unknown;
    parentId?: unknown;
    planId: string;
}): CheckoutParent | null {
    const model = params.parentModel === undefined || params.parentModel === ""
        ? "Plan"
        : params.parentModel;
    if (!isCheckoutParentModel(model)) return null;

    const rawId = params.parentId === undefined || params.parentId === ""
        ? (model === "Plan" ? params.planId : undefined)
        : params.parentId;
    if (!isObjectIdString(rawId)) return null;
    if (model === "Plan" && rawId !== params.planId) return null;

    return { parentModel: model, parentId: rawId, category: CHECKOUT_PARENT_CATEGORIES[model] };
}
