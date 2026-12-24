// The part of PayPal's REST API the app calls. Paths, fields, status codes and
// error names are those of developer.paypal.com/docs/api (Orders v2, Catalog
// Products v1, Subscriptions v1, Webhooks v1).
import { isRecord } from "../../setup/isRecord";
import { isSignedByPayPal } from "./messages";
import { makeId, type Money, type Order, type PayPalRecords, type Subscription } from "./records";

export interface Answer {
    status: number;
    body?: unknown;
}

interface Call {
    clientId: string;
    body: Record<string, unknown>;
    records: PayPalRecords;
}

const BUYER_PAGES = "https://www.sandbox.paypal.com";

/** A client id is any text; its secret must be this. Another secret is refused, as PayPal does. */
export const secretOf = (clientId: string) => `secret-of-${clientId}`;

const refuse = (status: number, name: string, issue?: string): Answer => ({
    status,
    body: { name, message: `Stand-in: ${issue ?? name}`, debug_id: makeId("", 13).toLowerCase(), details: issue ? [{ issue, description: issue }] : [], links: [] },
});
const NOT_FOUND = refuse(404, "RESOURCE_NOT_FOUND", "INVALID_RESOURCE_ID");

const readRecord = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});
const readFirst = (value: unknown) => readRecord(Array.isArray(value) ? value[0] : undefined);
const readPages = (body: Record<string, unknown>) => {
    const { return_url, cancel_url } = readRecord(body.application_context);
    return { return_url: String(return_url), cancel_url: String(cancel_url) };
};

function readMoney(value: unknown): Money | undefined {
    const { currency_code, value: amount } = readRecord(value);
    const isMoney = typeof currency_code === "string" && /^[A-Z]{3}$/.test(currency_code) && typeof amount === "string" && /^\d+(\.\d{1,2})?$/.test(amount);
    return isMoney ? { currency_code, value: amount } : undefined;
}

/** `Basic` of the client and its secret gives a token; the token names the client. */
export function readClient(authorization = ""): string | undefined {
    const [scheme, value = ""] = authorization.split(" ");
    if (scheme === "Bearer") return /^token-of-(.+)$/.exec(value)?.[1];
    const [clientId = "", secret] = Buffer.from(value, "base64").toString("utf8").split(":");
    return scheme === "Basic" && secret === secretOf(clientId) ? clientId : undefined;
}

function showOrder(order: Order) {
    const captures = order.captureId ? [{ id: order.captureId, status: "COMPLETED", amount: order.amount, final_capture: true, custom_id: order.customId }] : undefined;
    return {
        id: order.id,
        intent: "CAPTURE",
        status: order.status,
        purchase_units: [{ reference_id: "default", amount: order.amount, custom_id: order.customId, ...(captures ? { payments: { captures } } : {}) }],
        links: [{ href: `${BUYER_PAGES}/checkoutnow?token=${order.id}`, rel: "approve", method: "GET" }],
    };
}

function createOrder({ clientId, body, records }: Call): Answer {
    const unit = readFirst(body.purchase_units);
    const amount = readMoney(unit.amount);
    if (body.intent !== "CAPTURE" || !amount) return refuse(400, "INVALID_REQUEST", "INVALID_PARAMETER_VALUE");
    const order: Order = { id: makeId(), clientId, status: "CREATED", amount, customId: String(unit.custom_id ?? ""), pages: readPages(body), cardIsDeclined: false };
    records.orders.set(order.id, order);
    return { status: 201, body: showOrder(order) };
}

function captureOrder(order: Order): Answer {
    if (order.status === "COMPLETED") return refuse(422, "UNPROCESSABLE_ENTITY", "ORDER_ALREADY_CAPTURED");
    if (order.status !== "APPROVED") return refuse(422, "UNPROCESSABLE_ENTITY", "ORDER_NOT_APPROVED");
    // The buyer may approve the same order again with another card.
    if (order.cardIsDeclined) return refuse(422, "UNPROCESSABLE_ENTITY", "INSTRUMENT_DECLINED");
    order.status = "COMPLETED";
    order.captureId = makeId();
    return { status: 201, body: showOrder(order) };
}

function createPlan({ clientId, body, records }: Call): Answer {
    const firstPrice = readMoney(readRecord(readFirst(body.billing_cycles).pricing_scheme).fixed_price);
    if (records.products.get(String(body.product_id))?.clientId !== clientId) return NOT_FOUND;
    if (!firstPrice) return refuse(400, "INVALID_REQUEST", "INVALID_PARAMETER_VALUE");
    const plan = { id: makeId("P-", 24), clientId, name: String(body.name), firstPrice };
    records.plans.set(plan.id, plan);
    return { status: 201, body: { id: plan.id, product_id: body.product_id, name: plan.name, status: "ACTIVE" } };
}

const showSubscription = (subscription: Subscription) => ({
    id: subscription.id,
    status: subscription.status,
    plan_id: subscription.plan.id,
    custom_id: subscription.customId,
    links: [{ href: `${BUYER_PAGES}/webapps/billing/subscriptions?ba_token=${subscription.id}`, rel: "approve", method: "GET" }],
});

function createSubscription({ clientId, body, records }: Call): Answer {
    const plan = records.plans.get(String(body.plan_id));
    if (plan?.clientId !== clientId) return NOT_FOUND;
    const subscription: Subscription = { id: makeId("I-", 12), clientId, status: "APPROVAL_PENDING", plan, customId: String(body.custom_id ?? ""), pages: readPages(body) };
    records.subscriptions.set(subscription.id, subscription);
    return { status: 201, body: showSubscription(subscription) };
}

function cancelSubscription(subscription: Subscription): Answer {
    if (subscription.status !== "ACTIVE") return refuse(422, "UNPROCESSABLE_ENTITY", "SUBSCRIPTION_STATUS_INVALID");
    subscription.status = "CANCELLED";
    return { status: 204 };
}

function answerAboutOrder(id: string, action: string | undefined, method: string, { clientId, records }: Call): Answer {
    const order = records.orders.get(id);
    if (order?.clientId !== clientId) return NOT_FOUND;
    if (method === "POST" && action === "capture") return captureOrder(order);
    return method === "GET" && !action ? { status: 200, body: showOrder(order) } : NOT_FOUND;
}

function answerAboutSubscription(id: string, action: string | undefined, method: string, { clientId, records }: Call): Answer {
    const subscription = records.subscriptions.get(id);
    if (subscription?.clientId !== clientId) return NOT_FOUND;
    if (method === "POST" && action === "cancel") return cancelSubscription(subscription);
    return method === "GET" && !action ? { status: 200, body: showSubscription(subscription) } : NOT_FOUND;
}

/** Answers one call of the app's server, or `undefined` for a path the stand-in does not know. */
export function answerApiCall(method: string, path: string, authorization: string | undefined, body: Record<string, unknown>, records: PayPalRecords): Answer | undefined {
    const clientId = readClient(authorization);
    if (path === "/v1/oauth2/token") {
        if (!clientId) return { status: 401, body: { error: "invalid_client", error_description: "Client Authentication failed" } };
        return { status: 200, body: { access_token: `token-of-${clientId}`, token_type: "Bearer", expires_in: 32400, scope: "" } };
    }
    if (!clientId) return refuse(401, "AUTHENTICATION_FAILURE");
    const call = { clientId, body, records };
    const [, , area, kind, id, action] = path.split("/");
    if (area === "checkout" && kind === "orders") return id ? answerAboutOrder(id, action, method, call) : createOrder(call);
    if (area === "billing" && kind === "subscriptions") return id ? answerAboutSubscription(id, action, method, call) : createSubscription(call);
    if (area === "billing" && kind === "plans" && method === "POST") return createPlan(call);
    if (area === "catalogs" && kind === "products" && method === "POST") {
        const product = { id: makeId("PROD-") };
        records.products.set(product.id, { clientId });
        return { status: 201, body: { ...product, name: body.name } };
    }
    if (path === "/v1/notifications/verify-webhook-signature") return { status: 200, body: { verification_status: isSignedByPayPal(body) ? "SUCCESS" : "FAILURE" } };
    return undefined;
}
