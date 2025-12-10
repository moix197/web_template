/**
 * Client-safe exports from @moix197/payments
 * ONLY exports types that don't depend on server-only code.
 * Safe for components and transpiled code.
 */

// Type exports (compile-time only)
export * from "./src/types";

// NOTE: All server-only code moved to server.ts
// Use: import { PayPalProvider, findOrCreatePaymentContact } from "@moix197/payments/server";