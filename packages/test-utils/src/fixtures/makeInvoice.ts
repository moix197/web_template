import mongoose from "mongoose";
import { type PaymentStatus } from "@moix197/helpers";
import { deepMerge } from "./deepMerge";

/**
 * Minimal invoice shape for test code. Uses `PaymentStatus` from
 * `@moix197/helpers` — if the canonical enum drops "pending", TypeScript
 * will flag this file.
 */
export interface TestInvoice {
    _id: string;
    tenantId: string;
    kind: "one_time" | "recurring";
    parentModel: string;
    parent_id: string;
    provider: "mercadopago" | "paypal";
    amountDue: number;
    currency: string;
    status: PaymentStatus;
}

let invoiceCounter = 0;

/**
 * Builds a valid default invoice with `status: "pending"`. `tenantId` is
 * always populated.
 */
export function makeInvoice(overrides?: Partial<TestInvoice>): TestInvoice {
    invoiceCounter += 1;
    const base: TestInvoice = {
        _id: new mongoose.Types.ObjectId().toString(),
        tenantId: new mongoose.Types.ObjectId().toString(),
        kind: "recurring",
        parentModel: "Subscription",
        parent_id: new mongoose.Types.ObjectId().toString(),
        provider: "paypal",
        amountDue: 99,
        currency: "USD",
        status: "pending",
    };
    return deepMerge(base, overrides);
}

export function __resetInvoiceCounter(): void {
    invoiceCounter = 0;
}
