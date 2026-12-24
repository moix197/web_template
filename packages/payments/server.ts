/**
 * Server-only exports from @moix197/payments
 * Contains exports that depend on MongoDB, payment SDKs, or other server-only code.
 * DO NOT import from this file in client-side code!
 */

export * from "./src/helpers/tenantStatus";
export * from "./src/helpers/publicMerchantAccount";

// Document shapes + injected db function types
export * from "./src/documents";

// Connector contract + provider registry
export * from "./src/interface";
export * from "./src/registry";

// Payment providers (PayPal SDK)
export * from "./src/providers/paypal";

// MercadoPago provider (server-only; Node crypto webhook verification)
export * from "./src/providers/mercadopago";

// Side-effect: register built-in provider factories on the singleton registry
// at import time, so initializePaymentProvider can resolve them at runtime.
import "./src/providers/register";

// Payment helpers (use @moix197/db/server)
export * from "./src/helpers";
export * from "./src/helpers/validateMerchantAccountCredentials";

// PayPal webhook handler (extracted for testability)
export * from "./src/helpers/paypalWebhookHandler";

// Provider-agnostic webhook dispatcher (Phase 2)
export * from "./src/helpers/webhookDispatcher";
// Webhook verifying-account selection + tenant authority binding
export * from "./src/helpers/webhookAuthority";
export * from "./src/helpers/transactionLookup";
export { assertWriteMatched } from "./src/helpers/assertWriteMatched";
export * from "./src/helpers/paymentIndexGate";
// One capture at a time per invoice
export * from "./src/helpers/captureInvoice";
export * from "./src/helpers/captureLookup";
export * from "./src/helpers/captureAccount";
export * from "./src/helpers/unfinishedPayments";
export * from "./src/helpers/unpaidInvoice";
export * from "./src/helpers/captureErrors";
export * from "./src/helpers/recordClaim";

// Queue name constant
export { SUBSCRIPTION_QUEUE } from "./src/constants";

// Subscription workers (use @moix197/db/server)
export * from "./src/workers/subscriptionWorkers";
