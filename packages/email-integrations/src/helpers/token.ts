const PERMANENT_OAUTH_ERRORS = ["invalid_grant", "invalid_client", "unauthorized_client"];
const REFRESH_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes

export function needsRefresh(tokenExpiry: number): boolean {
    return Date.now() >= tokenExpiry - REFRESH_THRESHOLD_MS;
}

export function isPermanentOAuthError(error: { includes(code: string): unknown }): boolean {
    return PERMANENT_OAUTH_ERRORS.some((e) => error.includes(e));
}
