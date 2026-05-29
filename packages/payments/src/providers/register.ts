/**
 * Provider factory registration — side-effect module.
 *
 * Importing this module registers the built-in payment provider factories
 * against the process-wide {@link providerRegistry}. It runs at import time of
 * the package's SERVER entrypoint (`server.ts`) so that
 * `initializePaymentProvider` can resolve providers at runtime.
 *
 * Why a dedicated side-effect module (not `registry.ts`)?
 *   - `registry.ts` is re-exported from the CLIENT-safe `index.ts`. Registering
 *     providers there would pull the PayPal SDK (server-only) into client
 *     bundles.
 *   - This module imports `paypal.ts` + `registry.ts` + `helpers.ts`; none of
 *     those import this module, so there is no import cycle.
 *
 * Phase 2: PayPalProvider now implements PaymentProvider — no cast required.
 *
 * @package @moix197/payments
 */

import { providerRegistry } from "../registry";
import { PayPalProvider } from "./paypal";
import { MercadoPagoProvider } from "./mercadopago";
import { validatePayPalCredentials } from "../helpers";

providerRegistry.register("paypal", ({ merchantAccount, tenantId }) => {
    // Preserve the credential validation initializePaymentProvider used to run.
    if (!validatePayPalCredentials(merchantAccount.credentials)) {
        throw new Error("Invalid PayPal credentials in merchant account");
    }

    return new PayPalProvider(
        merchantAccount.credentials,
        tenantId,
        merchantAccount.mode || "sandbox"
    );
});

providerRegistry.register("mercadopago", ({ merchantAccount, tenantId }) => {
    // Server-only. MercadoPago needs no eager credential validation here —
    // `verifyWebhookSignature` rejects when `mp_webhook_secret` is absent, and
    // subscription methods (Phase 5) validate their own inputs.
    return new MercadoPagoProvider(
        merchantAccount.credentials,
        tenantId,
        merchantAccount.mode || "sandbox"
    );
});
