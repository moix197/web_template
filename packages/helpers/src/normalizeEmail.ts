/**
 * Canonical form of an email address for lookups and keys (trim + lowercase).
 * Use it once at every entry point (magic link, OTP, account lookup, rate
 * limit keys) so the same inbox never yields two identities. Aliases
 * (plus-addressing, Gmail dots) are deliberately kept distinct.
 */
export function normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
}
