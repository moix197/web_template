/**
 * Payment Provider Initialization Helper - designed to be hook-compatible
 *
 * Current: Called directly from payment routes
 * Future: Can be wrapped in custom hook for config-driven payments:
 *   { type: "payment:initializeProvider", params: {...} }
 *
 * @package @moix197/payments
 */

import type { PaymentProvider } from "../interface";
import { providerRegistry } from "../registry";
import type { MerchantAccountDoc } from "../documents";

export interface InitializeProviderParams {
    provider: string;
    merchantAccount: MerchantAccountDoc; // From DB (credentials auto-decrypted)
    tenantId: string;
}

/**
 * Initialize the appropriate payment provider.
 *
 * Resolves the provider factory from {@link providerRegistry} and constructs a
 * normalized {@link PaymentProvider}. Provider-specific credential validation
 * lives inside each factory (registered in later phases), so callers stay
 * provider-agnostic.
 *
 * @throws Error if the provider name is not registered.
 */
export function initializePaymentProvider(
    params: InitializeProviderParams
): PaymentProvider {
    const { provider, merchantAccount, tenantId } = params;

    const factory = providerRegistry.resolve(provider);

    return factory({ merchantAccount, tenantId });
}
