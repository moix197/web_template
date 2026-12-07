/**
 * Client-safe exports from @moix197/payments
 * ONLY exports types that don't depend on server-only code.
 * Safe for components and transpiled code.
 */

// Type exports (compile-time only)
export * from "./src/types";

// Connector contract types (compile-time only) + registry (no server-only deps)
export type {
    PaymentProvider,
    CanonicalPaymentEvent,
    CaptureResponse,
    PaymentDetails,
    SubscriptionDetails,
    ProviderFactory,
    CreateSubscriptionParams,
    CreateSubscriptionPlanDeps,
    ParseWebhookEventDeps,
    BillablePlan,
    SubscriptionPlanInput,
    WebhookHeaders,
} from "./src/interface";

// Document shapes + injected db function types (compile-time only)
export type * from "./src/documents";
export { ProviderRegistry, providerRegistry } from "./src/registry";

// NOTE: All server-only code moved to server.ts
// Use: import { PayPalProvider, findOrCreatePaymentContact } from "@moix197/payments/server";