import { randomBytes } from "node:crypto";

export interface Money {
    currency_code: string;
    value: string;
}

/** What the buyer chose on PayPal's page. */
export type Choice = "pay" | "declined-card" | "cancel";

interface Pages {
    return_url: string;
    cancel_url: string;
}

export interface Order {
    id: string;
    clientId: string;
    status: "CREATED" | "APPROVED" | "COMPLETED";
    amount: Money;
    customId: string;
    pages: Pages;
    cardIsDeclined: boolean;
    captureId?: string;
}

export interface Plan {
    id: string;
    clientId: string;
    name: string;
    firstPrice: Money;
}

export interface Subscription {
    id: string;
    clientId: string;
    status: "APPROVAL_PENDING" | "ACTIVE" | "CANCELLED";
    plan: Plan;
    customId: string;
    pages: Pages;
}

/** A message PayPal sent to the app, and what the app answered each time. */
export interface Message {
    id: string;
    type: string;
    /** The order or subscription it is about. */
    about: string;
    body: Record<string, unknown>;
    answers: number[];
}

/** Everything the stand-in remembers. Kept in memory, gone with the test run. */
export class PayPalRecords {
    readonly products = new Map<string, { clientId: string }>();
    readonly plans = new Map<string, Plan>();
    readonly orders = new Map<string, Order>();
    readonly subscriptions = new Map<string, Subscription>();
    readonly messages = new Map<string, Message>();
}

/** 17 capital letters and digits, the form of PayPal's order and capture ids. */
export function makeId(prefix = "", length = 17): string {
    const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";
    return prefix + Array.from(randomBytes(length), (byte) => letters[byte % letters.length]).join("");
}
