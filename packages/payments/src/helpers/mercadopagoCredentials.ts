import type { MercadoPagoCredentials } from "../types";

/**
 * Access token from a merchant account's credentials. The provider form saves
 * `mp_access_token` (like PayPal's `pp_*` keys); `access_token` is the legacy key.
 */
export function getMercadoPagoAccessToken(credentials: MercadoPagoCredentials | null | undefined): string | null {
    const token = credentials?.mp_access_token || credentials?.access_token;
    return typeof token === "string" && token.trim().length > 0 ? token : null;
}
