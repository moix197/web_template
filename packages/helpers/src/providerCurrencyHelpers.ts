/**
 * Pure helpers describing which payment providers support which currencies,
 * and which connected merchant accounts are eligible for a given plan currency.
 *
 * Safe to import from both client and server code — no backend dependencies.
 *
 * MercadoPago only processes ARS; PayPal processes the major non-ARS currencies.
 * An account may override the provider default via its own `supportedCurrencies`.
 */

/**
 * Fallback currency support per provider, used when an account does not declare
 * its own `supportedCurrencies`. Not exhaustive for PayPal — covers the major
 * currencies. Unknown providers fall back to `[]` (no eligibility — safe default).
 */
export const PROVIDER_CURRENCY_DEFAULTS: Record<string, string[]> = {
    mercadopago: ["ARS"],
    paypal: ["USD", "EUR", "GBP", "CAD", "AUD", "MXN", "BRL"],
};

/** Shape of a merchant account used by the currency-gating helpers. */
export interface MerchantAccountForGating {
    _id: string;
    provider: string;
    status: string;
    supportedCurrencies?: string[];
}

/**
 * Returns the currencies an account supports.
 *
 * When `account.supportedCurrencies` is a non-empty array, it wins (explicit
 * tenant override). Otherwise falls back to `PROVIDER_CURRENCY_DEFAULTS[provider]`,
 * or `[]` for an unknown provider.
 */
export function getProviderSupportedCurrencies(
    provider: string,
    account?: { supportedCurrencies?: string[] },
): string[] {
    const override = account?.supportedCurrencies;
    if (Array.isArray(override) && override.length > 0) {
        return override;
    }
    return PROVIDER_CURRENCY_DEFAULTS[provider] ?? [];
}

/**
 * Returns true when `currency` is supported by the account's provider (or its
 * explicit `supportedCurrencies` override). Comparison is case-insensitive.
 */
export function isCurrencySupportedByAccount(
    account: { provider: string; supportedCurrencies?: string[] },
    currency: string,
): boolean {
    if (!currency) return false;
    const supported = getProviderSupportedCurrencies(account.provider, account);
    const target = currency.toUpperCase();
    return supported.some((c) => c.toUpperCase() === target);
}

/**
 * Filters merchant accounts down to those that are both `connected` and support
 * the given plan currency. Generic over the account shape so callers can pass
 * their own richer document type.
 */
export function getEligibleMerchantAccounts<
    T extends { provider: string; status: string; supportedCurrencies?: string[] },
>(accounts: T[], planCurrency: string): T[] {
    if (!Array.isArray(accounts) || accounts.length === 0) {
        return [];
    }
    return accounts.filter(
        (account) =>
            account.status === "connected" &&
            isCurrencySupportedByAccount(account, planCurrency),
    );
}
