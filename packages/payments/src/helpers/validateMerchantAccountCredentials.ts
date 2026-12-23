/**
 * validateMerchantAccountCredentials — provider dispatcher for credential validation.
 *
 * Routes to the correct provider's static `validateCredentials` method based on
 * `account.provider`. Throws a descriptive error for unknown providers.
 *
 * Server-only: imported from @moix197/payments/server (not the client-safe index).
 */
import { MercadoPagoProvider } from "../providers/mercadopago";
import { PayPalProvider } from "../providers/paypal";
import type { MercadoPagoCredentials, PayPalCredentials } from "../types";

export async function validateMerchantAccountCredentials(account: {
    provider: string;
    credentials: unknown;
    mode?: "sandbox" | "live";
}): Promise<{ ok: boolean; error?: string }> {
    const mode = account.mode ?? "sandbox";
    // Unchecked casts: these methods ARE the check. A missing key is refused by
    // the provider and missing credentials throw inside their try, so both
    // come back as `{ ok: false }`.
    switch (account.provider) {
        case "mercadopago":
            return MercadoPagoProvider.validateCredentials(
                account.credentials as MercadoPagoCredentials
            );
        case "paypal":
            return PayPalProvider.validateCredentials(
                account.credentials as PayPalCredentials,
                mode
            );
        default:
            throw new Error(
                `validateMerchantAccountCredentials: unknown provider "${account.provider}". ` +
                `Supported providers: "mercadopago", "paypal".`
            );
    }
}
