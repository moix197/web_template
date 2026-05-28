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
 * NOTE: The factory returns a real `PayPalProvider` cast to `PaymentProvider`.
 * `PayPalProvider` does NOT yet implement the `PaymentProvider` interface — that
 * happens in Phase 2, after which this cast becomes unnecessary. The live routes
 * still call the original `PayPalProvider` method names via their own
 * `as unknown as PayPalProvider` cast, so the factory must return a genuine
 * `PayPalProvider` instance.
 *
 * @package @moix197/payments
 */

import type { PaymentProvider } from "../interface";
import { providerRegistry } from "../registry";
import { PayPalProvider } from "./paypal";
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
        // Phase 2 makes PayPalProvider implement PaymentProvider; until then the
        // cast bridges the structural gap so the factory type-checks.
    ) as unknown as PaymentProvider;
});
