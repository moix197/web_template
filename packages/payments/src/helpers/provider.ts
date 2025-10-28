/**
 * Payment Provider Initialization Helper - designed to be hook-compatible
 *
 * Current: Called directly from payment routes
 * Future: Can be wrapped in custom hook for config-driven payments:
 *   { type: "payment:initializeProvider", params: {...} }
 *
 * @package @moix197/payments
 */

import { PayPalProvider } from "../providers/paypal";
import { MercadoPagoProvider } from "../providers/mercadopago";
import {
    validatePayPalCredentials,
    validateMercadoPagoCredentials,
} from "../helpers";

export interface InitializeProviderParams {
    provider: "paypal" | "mercadopago";
    merchantAccount: any; // From DB (credentials auto-decrypted)
    tenantId: string;
}

/**
 * Initialize the appropriate payment provider
 *
 * Flow:
 * 1. Validate provider-specific credentials
 * 2. Initialize PayPalProvider or MercadoPagoProvider
 * 3. Return typed provider instance
 */
export function initializePaymentProvider(
    params: InitializeProviderParams
): PayPalProvider | MercadoPagoProvider {
    const { provider, merchantAccount, tenantId } = params;

    if (provider === "paypal") {
        // Validate PayPal credentials
        if (!validatePayPalCredentials(merchantAccount.credentials)) {
            throw new Error("Invalid PayPal credentials in merchant account");
        }

        // Initialize PayPal provider
        return new PayPalProvider(
            merchantAccount.credentials,
            tenantId,
            merchantAccount.mode || "sandbox"
        );
    } else if (provider === "mercadopago") {
        // Validate MercadoPago credentials
        if (!validateMercadoPagoCredentials(merchantAccount.credentials)) {
            throw new Error(
                "Invalid MercadoPago credentials in merchant account"
            );
        }

        // Initialize MercadoPago provider
        return new MercadoPagoProvider(
            merchantAccount.credentials,
            tenantId
        );
    }

    throw new Error(`Unsupported payment provider: ${provider}`);
}
