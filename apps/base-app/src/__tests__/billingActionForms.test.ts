import { describe, it, expect } from "vitest";
import {
    EMPTY_BILLING_FORM,
    buildActionRequest,
    type BillingFormValues,
    type BillingTargetRef,
} from "@/lib/billingActionForms";

const ID = "64b0000000000000000000c1";
const NOW = new Date("2026-12-07T00:00:00Z");

const makeValues = (overrides: Partial<BillingFormValues> = {}): BillingFormValues => ({
    ...EMPTY_BILLING_FORM,
    reason: "Partner deal, ticket #812",
    ...overrides,
});
const makeTarget = (overrides: Partial<BillingTargetRef> = {}): BillingTargetRef => ({
    id: ID,
    status: "pending",
    amountDue: 49,
    currency: "USD",
    ...overrides,
});

describe("buildActionRequest: shared rules", () => {
    it("requires a target", () => {
        const r = buildActionRequest("void-invoice", null, makeValues(), NOW);
        expect(r).toEqual({ ok: false, errors: { target: "targetRequired" } });
    });

    it("rejects a target id that is not a 24-hex id", () => {
        const r = buildActionRequest("void-invoice", makeTarget({ id: "nope" }), makeValues(), NOW);
        expect(r).toEqual({ ok: false, errors: { target: "targetRequired" } });
    });

    it("requires a non-blank reason of at most 1000 characters", () => {
        const blank = buildActionRequest("void-invoice", makeTarget(), makeValues({ reason: "   " }), NOW);
        const long = buildActionRequest("void-invoice", makeTarget(), makeValues({ reason: "x".repeat(1001) }), NOW);
        expect(blank).toEqual({ ok: false, errors: { reason: "reasonRequired" } });
        expect(long).toEqual({ ok: false, errors: { reason: "reasonTooLong" } });
        expect(buildActionRequest("void-invoice", makeTarget(), makeValues({ reason: "x".repeat(1000) }), NOW).ok).toBe(true);
    });

    it("trims the reason and sends the target status as expectedStatus", () => {
        const r = buildActionRequest("void-invoice", makeTarget(), makeValues({ reason: "  dup  " }), NOW);
        expect(r).toEqual({ ok: true, body: { invoiceId: ID, expectedStatus: "pending", reason: "dup" } });
    });
});

describe("comp-subscription", () => {
    const sub = makeTarget({ status: "pending_activation" });

    it("sends an ISO future periodEnd", () => {
        const r = buildActionRequest("comp-subscription", sub, makeValues({ periodEnd: "2027-03-01T00:00:00Z" }), NOW);
        expect(r).toEqual({
            ok: true,
            body: {
                subscriptionId: ID,
                expectedStatus: "pending_activation",
                periodEnd: "2027-03-01T00:00:00.000Z",
                reason: "Partner deal, ticket #812",
            },
        });
    });

    it.each(["", "not a date", "2026-12-01T00:00:00Z"])("rejects periodEnd %j", (periodEnd) => {
        const r = buildActionRequest("comp-subscription", sub, makeValues({ periodEnd }), NOW);
        expect(r).toEqual({ ok: false, errors: { periodEnd: "periodEndInvalid" } });
    });
});

describe("cancel-subscription", () => {
    it.each(["cancelled", "expired"])("refuses a %s subscription", (status) => {
        const r = buildActionRequest("cancel-subscription", makeTarget({ status }), makeValues(), NOW);
        expect(r).toEqual({ ok: false, errors: { target: "targetStatusNotAllowed" } });
    });

    it("builds the body for an active subscription", () => {
        const r = buildActionRequest("cancel-subscription", makeTarget({ status: "active" }), makeValues(), NOW);
        expect(r).toEqual({
            ok: true,
            body: { subscriptionId: ID, expectedStatus: "active", reason: "Partner deal, ticket #812" },
        });
    });
});

describe("confirm-provider-cancelled", () => {
    it.each(["active", "cancelled", "expired"])("builds the body for a %s subscription", (status) => {
        const r = buildActionRequest("confirm-provider-cancelled", makeTarget({ status }), makeValues(), NOW);
        expect(r).toEqual({
            ok: true,
            body: { subscriptionId: ID, expectedStatus: status, reason: "Partner deal, ticket #812" },
        });
    });
});

describe("mark-invoice-paid", () => {
    const paid = (overrides: Partial<BillingFormValues> = {}) =>
        makeValues({ amount: "49", currency: "usd", externalReference: "BANK-1", ...overrides });

    it("builds the body with a numeric amount and upper-case currency", () => {
        const r = buildActionRequest("mark-invoice-paid", makeTarget(), paid(), NOW);
        expect(r).toEqual({
            ok: true,
            body: {
                invoiceId: ID,
                amount: 49,
                currency: "USD",
                externalReference: "BANK-1",
                expectedStatus: "pending",
                reason: "Partner deal, ticket #812",
            },
        });
    });

    it.each(["paid", "refunded"])("refuses an invoice in %s", (status) => {
        const r = buildActionRequest("mark-invoice-paid", makeTarget({ status }), paid(), NOW);
        expect(r).toEqual({ ok: false, errors: { target: "targetStatusNotAllowed" } });
    });

    it.each(["", "0", "-5", "abc"])("rejects amount %j", (amount) => {
        const r = buildActionRequest("mark-invoice-paid", makeTarget(), paid({ amount }), NOW);
        expect(r).toEqual({ ok: false, errors: { amount: "amountInvalid" } });
    });

    it("rejects a bad currency, a missing and an over-long reference", () => {
        expect(buildActionRequest("mark-invoice-paid", makeTarget(), paid({ currency: "US" }), NOW)).toEqual({
            ok: false,
            errors: { currency: "currencyInvalid" },
        });
        expect(buildActionRequest("mark-invoice-paid", makeTarget(), paid({ externalReference: " " }), NOW)).toEqual({
            ok: false,
            errors: { externalReference: "externalReferenceRequired" },
        });
        expect(
            buildActionRequest("mark-invoice-paid", makeTarget(), paid({ externalReference: "x".repeat(201) }), NOW),
        ).toEqual({ ok: false, errors: { externalReference: "externalReferenceTooLong" } });
    });

    it("mirrors the server sufficiency check (currency match, amount covers invoice)", () => {
        expect(buildActionRequest("mark-invoice-paid", makeTarget(), paid({ currency: "EUR" }), NOW)).toEqual({
            ok: false,
            errors: { currency: "currencyMismatch" },
        });
        expect(buildActionRequest("mark-invoice-paid", makeTarget(), paid({ amount: "48.99" }), NOW)).toEqual({
            ok: false,
            errors: { amount: "amountShort" },
        });
    });
});

describe("void-invoice", () => {
    it.each(["paid", "void", "refunded"])("refuses an invoice in %s", (status) => {
        const r = buildActionRequest("void-invoice", makeTarget({ status }), makeValues(), NOW);
        expect(r).toEqual({ ok: false, errors: { target: "targetStatusNotAllowed" } });
    });
});

describe("refund-invoice", () => {
    const paidInvoice = makeTarget({ status: "paid" });

    it("only starts from a paid invoice", () => {
        const r = buildActionRequest("refund-invoice", makeTarget({ status: "pending" }), makeValues(), NOW);
        expect(r).toEqual({ ok: false, errors: { target: "targetStatusNotAllowed" } });
    });

    const SUB = "64b0000000000000000000b1";
    const linkedInvoice = (status: string) => makeTarget({ status: "paid", linkedSubscription: { id: SUB, status } });

    it("omits the subscription fields unless endSubscription is checked", () => {
        const r = buildActionRequest("refund-invoice", linkedInvoice("active"), makeValues(), NOW);
        expect(r).toEqual({
            ok: true,
            body: { invoiceId: ID, expectedStatus: "paid", reason: "Partner deal, ticket #812" },
        });
    });

    it("needs a loaded linked subscription in a cancellable status to end it", () => {
        const missing = buildActionRequest("refund-invoice", paidInvoice, makeValues({ endSubscription: true }), NOW);
        const ended = buildActionRequest("refund-invoice", linkedInvoice("cancelled"), makeValues({ endSubscription: true }), NOW);
        expect(missing).toEqual({ ok: false, errors: { endSubscription: "linkedSubscriptionMissing" } });
        expect(ended).toEqual({ ok: false, errors: { endSubscription: "linkedSubscriptionEnded" } });
    });

    it("pre-fills expectedSubscriptionStatus from the linked subscription's loaded status", () => {
        const paused = buildActionRequest("refund-invoice", linkedInvoice("paused"), makeValues({ endSubscription: true }), NOW);
        expect(paused).toEqual({
            ok: true,
            body: {
                invoiceId: ID,
                endSubscription: true,
                expectedSubscriptionStatus: "paused",
                expectedStatus: "paid",
                reason: "Partner deal, ticket #812",
            },
        });
    });
});

describe("reactivate-tenant", () => {
    it("accepts paused and inactive tenants only", () => {
        expect(buildActionRequest("reactivate-tenant", makeTarget({ status: "paused" }), makeValues(), NOW)).toEqual({
            ok: true,
            body: { tenantId: ID, expectedStatus: "paused", reason: "Partner deal, ticket #812" },
        });
        expect(buildActionRequest("reactivate-tenant", makeTarget({ status: "active" }), makeValues(), NOW)).toEqual({
            ok: false,
            errors: { target: "targetStatusNotAllowed" },
        });
    });
});

// Cold start (first-use module transforms / ts-morph project build) is CPU-bound and slows several-fold under a parallel full-suite run; assertions are unchanged, only the 5s default is too tight.
describe("i18n coverage", { timeout: 30_000 }, () => {
    it("has en + es text for every action, help text and validation error", async () => {
        const { uiStrings } = await import("@moix197/i18n");
        const { BILLING_ACTION_NAMES } = await import("@/lib/billingActionForms");
        const t = uiStrings.billingAdmin as Record<string, { en: string; es: string }>;
        const errorKeys = [
            "targetRequired", "targetStatusNotAllowed", "reasonRequired", "reasonTooLong", "periodEndInvalid",
            "amountInvalid", "currencyInvalid", "currencyMismatch", "amountShort", "externalReferenceRequired",
            "externalReferenceTooLong", "linkedSubscriptionMissing", "linkedSubscriptionEnded",
        ];
        const keys = [
            ...BILLING_ACTION_NAMES.flatMap((n) => [`action.${n}`, `help.${n}`]),
            ...errorKeys.map((k) => `error.${k}`),
        ];
        for (const key of keys) {
            expect(t[key]?.en, key).toBeTruthy();
            expect(t[key]?.es, key).toBeTruthy();
        }
    });
});
