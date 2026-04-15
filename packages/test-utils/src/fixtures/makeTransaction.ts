import mongoose from "mongoose";
import { type PaymentStatus } from "@moix197/helpers";
import { deepMerge } from "./deepMerge";

/**
 * Minimal transaction shape for test code.
 */
export interface TestTransaction {
    _id: string;
    tenantId: string;
    transactionId: string;
    status: PaymentStatus;
    amount: number;
    currency: string;
    invoiceId: string;
    provider: "mercadopago" | "paypal";
}

let transactionCounter = 0;

/**
 * Builds a valid default transaction with `status: "paid"`. `tenantId` is
 * always populated. `transactionId` is a unique deterministic string —
 * override if a test pairs it with a specific PayPal fixture.
 */
export function makeTransaction(
    overrides?: Partial<TestTransaction>,
): TestTransaction {
    const n = ++transactionCounter;
    const base: TestTransaction = {
        _id: new mongoose.Types.ObjectId().toString(),
        tenantId: new mongoose.Types.ObjectId().toString(),
        transactionId: `TEST_TXN_${n}`,
        status: "paid",
        amount: 99,
        currency: "USD",
        invoiceId: new mongoose.Types.ObjectId().toString(),
        provider: "paypal",
    };
    return deepMerge(base, overrides);
}

export function __resetTransactionCounter(): void {
    transactionCounter = 0;
}
