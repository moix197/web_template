/**
 * Typed view of an inbound PayPal webhook payload.
 *
 * The body is untrusted JSON (`unknown`). It is read once here into the
 * documented PayPal shape: every field is optional and keeps only values of
 * the documented type, so callers can use optional chaining without casts.
 * Money amounts keep their string form so `parseFloat` sees exactly what it
 * saw on the raw body. The original body is still what gets stored
 * (`CanonicalPaymentEvent.raw`).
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
    /** Refund of a subscription sale (`PAYMENT.SALE.REFUNDED`): the refunded sale id. */
    sale_id?: string;
    amount?: PayPalWebhookAmount;
    /** v1 sale refund: cumulative amount refunded on the sale. */
    total_refunded_amount?: PayPalWebhookAmount;
    /** v2 capture refund: `total_refunded_amount` = cumulative amount refunded on the capture. */
    seller_payable_breakdown?: { total_refunded_amount?: PayPalWebhookAmount };
    purchase_units?: PayPalWebhookPurchaseUnit[];
    links?: PayPalWebhookLink[];
}

export interface PayPalWebhookPayload {
    id?: string;
    event_type?: string;
    /** When PayPal created the event (signed with the body). */
    create_time?: string;
    resource?: PayPalWebhookResource;
}

function readString(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}

function readArray<T>(value: unknown, readItem: (item: unknown) => T): T[] | undefined {
    return Array.isArray(value) ? value.map(readItem) : undefined;
}

/**
 * An amount leaf as the string `parseFloat` converts it to: `parseFloat(x)`
 * and `parseFloat(String(x))` are identical for every JSON value.
 */
function readNumericString(value: unknown): string | undefined {
    return value === null || value === undefined ? undefined : String(value);
}

function readAmount(value: unknown): PayPalWebhookAmount | undefined {
    if (!isRecord(value)) return undefined;
    return {
        total: readNumericString(value.total),
        value: readNumericString(value.value),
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
        sale_id: readString(value.sale_id),
        amount: readAmount(value.amount),
        total_refunded_amount: readAmount(value.total_refunded_amount),
        seller_payable_breakdown: isRecord(value.seller_payable_breakdown)
            ? { total_refunded_amount: readAmount(value.seller_payable_breakdown.total_refunded_amount) }
            : undefined,
        purchase_units: readArray(value.purchase_units, readPurchaseUnit),
        links: readArray(value.links, readLink),
    };
}

/** The `resource` of a PayPal webhook payload, or undefined when absent / not an object. */
export function readPayPalWebhookResource(payload: unknown): PayPalWebhookResource | undefined {
    return isRecord(payload) ? readResource(payload.resource) : undefined;
}

/**
 * Reads a PayPal webhook body. A null / undefined body throws the TypeError a
 * property read on it throws; any other non-object body reads as empty.
 */
export function readPayPalWebhookPayload(body: unknown): PayPalWebhookPayload {
    if (body === null || body === undefined) {
        throw new TypeError(`Cannot read properties of ${body} (reading 'id')`);
    }
    if (!isRecord(body)) return {};
    return {
        id: readString(body.id),
        event_type: readString(body.event_type),
        create_time: readString(body.create_time),
        resource: readResource(body.resource),
    };
}
