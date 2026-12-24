// PayPal's messages to the app (webhooks): signed, and sent again when the app
// does not answer with success. developer.paypal.com/api/rest/webhooks
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { makeId, type Message, type PayPalRecords, type Subscription } from "./records";

/** The id PayPal gives the app's webhook address, a setting of the app. */
export const WEBHOOK_ID = "WH-E2E-STAND-IN";
const SIGNING_KEY = randomBytes(32);
const ATTEMPTS = 5;

const sign = (id: unknown, time: unknown, webhookId: unknown, body: unknown) =>
    createHmac("sha256", SIGNING_KEY).update([id, time, webhookId, JSON.stringify(body)].join("|")).digest("base64");

/** What `verify-webhook-signature` checks: this exact body, for this address, signed by PayPal. */
export function isSignedByPayPal(request: Record<string, unknown>): boolean {
    const { transmission_id, transmission_time, transmission_sig, webhook_id, webhook_event } = request;
    return webhook_id === WEBHOOK_ID && transmission_sig === sign(transmission_id, transmission_time, webhook_id, webhook_event);
}

/** Sends a message once and notes the app's answer. */
export async function deliver(message: Message, appUrl: string): Promise<number> {
    const [id, time] = [randomUUID(), new Date().toISOString()];
    const response = await fetch(`${appUrl}/api/webhooks/paypal`, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            "paypal-auth-algo": "SHA256withRSA",
            "paypal-cert-url": "https://api.sandbox.paypal.com/v1/notifications/certs/CERT-E2E",
            "paypal-transmission-id": id,
            "paypal-transmission-time": time,
            "paypal-transmission-sig": sign(id, time, WEBHOOK_ID, message.body),
        },
        body: JSON.stringify(message.body),
    });
    message.answers.push(response.status);
    return response.status;
}

async function deliverUntilTaken(message: Message, appUrl: string): Promise<void> {
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
        if ((await deliver(message, appUrl)) < 300) return;
        await wait(200 * attempt);
    }
}

function writeMessage(records: PayPalRecords, type: string, about: string, resourceType: string, resource: Record<string, unknown>): Message {
    const id = makeId("WH-");
    const body = { id, event_version: "1.0", create_time: new Date().toISOString(), resource_type: resourceType, event_type: type, summary: type, resource, links: [] };
    const message = { id, type, about, body, answers: [] };
    records.messages.set(id, message);
    return message;
}

/** The two messages that follow when a buyer agrees to a subscription: it is active, and the first payment. */
export async function announceSubscription(subscription: Subscription, records: PayPalRecords, appUrl: string): Promise<void> {
    const { id, customId, plan } = subscription;
    const activated = writeMessage(records, "BILLING.SUBSCRIPTION.ACTIVATED", id, "subscription", { id, status: "ACTIVE", plan_id: plan.id, custom_id: customId });
    const amount = { total: plan.firstPrice.value, currency: plan.firstPrice.currency_code };
    const paid = writeMessage(records, "PAYMENT.SALE.COMPLETED", id, "sale", { id: makeId(), state: "completed", amount, billing_agreement_id: id, custom: customId });
    await deliverUntilTaken(activated, appUrl);
    await deliverUntilTaken(paid, appUrl);
}
