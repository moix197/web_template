/**
 * What people can pay for in this app, next to core's plans
 * (`payments` in `packages/product/server.ts`). Read once at startup and
 * refused there when wrong: a request never adds to these lists. Server-only.
 */
import type { ProductPayments } from "@moix197/helpers";
import { settings } from "@moix197/product";
import { serverSettings } from "@moix197/product/server";

const PARENT_NAME_PATTERN = /^[A-Z][A-Za-z0-9]*$/;

const refuse = (problem: string): never => {
    throw new Error(`packages/product/server.ts, payments: ${problem}`);
};

export interface PaymentParents {
    /** Name stored on the invoice -> category. */
    readonly checkout: Readonly<Record<string, string>>;
    readonly records: readonly string[];
}

/** The product's lists, checked: only its own categories, each under one name. */
export function resolvePaymentParents(payments: ProductPayments = {}, ownCategories: readonly string[]): PaymentParents {
    const { checkoutParents = {}, recordParents = [] } = payments;
    const categories = Object.values(checkoutParents);
    for (const name of Object.keys(checkoutParents)) {
        if (!PARENT_NAME_PATTERN.test(name)) refuse(`checkoutParents "${name}": the name must be letters and digits, starting with a capital letter`);
    }
    for (const category of [...categories, ...recordParents]) {
        if (!ownCategories.includes(category)) refuse(`"${category}" is not a category of the product's industries`);
    }
    if (new Set(categories).size !== categories.length) refuse("checkoutParents lists a category twice");
    return { checkout: Object.freeze({ ...checkoutParents }), records: Object.freeze([...recordParents]) };
}

/** Core's records keep their names: an invoice "for" one of them would point at the wrong record. */
export function assertPaymentParentNames(parents: PaymentParents, coreModelNames: readonly string[]): void {
    const taken = Object.keys(parents.checkout).find((name) => coreModelNames.includes(name));
    if (taken !== undefined) refuse(`checkoutParents "${taken}": core uses this name`);
}

export const paymentParents = resolvePaymentParents(
    serverSettings.payments,
    (settings.industries ?? []).flatMap((industry) => Object.keys(industry.categories)),
);
