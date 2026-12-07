/**
 * Typed view of an inbound PayPal webhook payload.
 *
 * The body is untrusted JSON (`unknown`). It is read once here into the
 * documented PayPal shape: every field is optional and keeps only values of
 * the documented type, so callers can use optional chaining without casts.
 * The original body is still what gets stored (`CanonicalPaymentEvent.raw`).
 *
 * @package @moix197/payments
 */

import { isRecord } from "../documents";

/** v1 (`total` / `currency`) and v2 (`value` / `currency_code`) amount shapes. */
export interface PayPalWebhookAmount {
    total?: string;
    value?: string;
    currency?: string;
    currency_code?: string;
}

export interface PayPalWebhookCapture {
    id?: string;
    status?: string;
    amount?: PayPalWebhookAmount;
}

export interface PayPalWebhookPurchaseUnit {
    custom_id?: string;
    payments?: { captures?: PayPalWebhookCapture[] };
}

export interface PayPalWebhookLink {
    rel?: string;
    href?: string;
}

/**
 * Union of the `resource` fields read across the handled event families:
 * subscriptions (`id`), sales (`billing_agreement_id`, v1 `amount`), captures
 * (`status`, `custom_id`, v2 `amount`), orders (`purchase_units`) and
 * refunds / reversals (`capture_id`, `links`).
 */
export interface PayPalWebhookResource {
    id?: string;
    status?: string;
    custom_id?: string;
    billing_agreement_id?: string;
    capture_id?: string;
    amount?: PayPalWebhookAmount;
    purchase_units?: PayPalWebhookPurchaseUnit[];
    links?: PayPalWebhookLink[];
}

export interface PayPalWebhookPayload {
    id?: string;
    event_type?: string;
    resource?: PayPalWebhookResource;
}

function readString(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}

function readArray<T>(value: unknown, readItem: (item: unknown) => T): T[] | undefined {
    return Array.isArray(value) ? value.map(readItem) : undefined;
}

function readAmount(value: unknown): PayPalWebhookAmount | undefined {
    if (!isRecord(value)) return undefined;
    return {
        total: readString(value.total),
        value: readString(value.value),
        currency: readString(value.currency),
        currency_code: readString(value.currency_code),
    };
}

function readCapture(value: unknown): PayPalWebhookCapture {
    if (!isRecord(value)) return {};
    return {
        id: readString(value.id),
        status: readString(value.status),
        amount: readAmount(value.amount),
    };
}

function readPurchaseUnit(value: unknown): PayPalWebhookPurchaseUnit {
    if (!isRecord(value)) return {};
    const payments = value.payments;
    return {
        custom_id: readString(value.custom_id),
        payments: isRecord(payments)
            ? { captures: readArray(payments.captures, readCapture) }
            : undefined,
    };
}

function readLink(value: unknown): PayPalWebhookLink {
    if (!isRecord(value)) return {};
    return { rel: readString(value.rel), href: readString(value.href) };
}

function readResource(value: unknown): PayPalWebhookResource | undefined {
    if (!isRecord(value)) return undefined;
    return {
        id: readString(value.id),
        status: readString(value.status),
        custom_id: readString(value.custom_id),
        billing_agreement_id: readString(value.billing_agreement_id),
        capture_id: readString(value.capture_id),
        amount: readAmount(value.amount),
        purchase_units: readArray(value.purchase_units, readPurchaseUnit),
        links: readArray(value.links, readLink),
    };
}

/** The `resource` of a PayPal webhook payload, or undefined when absent / not an object. */
export function readPayPalWebhookResource(payload: unknown): PayPalWebhookResource | undefined {
    return isRecord(payload) ? readResource(payload.resource) : undefined;
}

/** Reads a PayPal webhook body. Throws when the body is not a JSON object. */
export function readPayPalWebhookPayload(body: unknown): PayPalWebhookPayload {
    if (!isRecord(body)) {
        throw new TypeError("PayPal webhook body must be a JSON object");
    }
    return {
        id: readString(body.id),
        event_type: readString(body.event_type),
        resource: readResource(body.resource),
    };
}
