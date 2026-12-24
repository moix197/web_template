/**
 * What a one-time checkout invoice may be "for" (its `parentModel`).
 *
 * The checkout route bills the caller's own tenant records only. Platform
 * billing (`Subscription`, `Tenant`) is never a valid checkout parent: those
 * invoices are issued by the SYSTEM tenant from verified provider webhooks.
 * An app passes its own kinds as `CheckoutParents`: a fixed server-side list,
 * never anything taken from the request.
 *
 * @package @moix197/payments
 */

import { isObjectIdString } from "@moix197/helpers";

/** Allowed checkout parent models -> the tenant-scoped category that holds them. */
export const CHECKOUT_PARENT_CATEGORIES = {
    Plan: "plans",
    Project: "projects",
} as const;

/** The app's own kinds: the name stored on the invoice -> the tenant-scoped category that holds the record. */
export type CheckoutParents = Readonly<Record<string, string>>;

/** Platform billing: not a checkout parent even when an app lists it. */
const PLATFORM_PARENTS: readonly string[] = ["Subscription", "Tenant"];

export interface CheckoutParent {
    parentModel: string;
    parentId: string;
    category: string;
}

function checkoutParentCategory(value: unknown, appParents: CheckoutParents): string | null {
    if (typeof value !== "string" || PLATFORM_PARENTS.includes(value)) return null;
    const list: CheckoutParents = Object.hasOwn(CHECKOUT_PARENT_CATEGORIES, value) ? CHECKOUT_PARENT_CATEGORIES : appParents;
    return Object.hasOwn(list, value) ? (list[value] ?? null) : null;
}

export function isCheckoutParentModel(value: unknown, appParents: CheckoutParents = {}): value is string {
    return checkoutParentCategory(value, appParents) !== null;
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
    appParents?: CheckoutParents;
}): CheckoutParent | null {
    const model = params.parentModel === undefined || params.parentModel === ""
        ? "Plan"
        : params.parentModel;
    const category = checkoutParentCategory(model, params.appParents ?? {});
    if (typeof model !== "string" || category === null) return null;

    const rawId = params.parentId === undefined || params.parentId === ""
        ? (model === "Plan" ? params.planId : undefined)
        : params.parentId;
    if (!isObjectIdString(rawId)) return null;
    if (model === "Plan" && rawId !== params.planId) return null;

    return { parentModel: model, parentId: rawId, category };
}
