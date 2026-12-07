"use client";
// Internal wrapper — all next-auth/react signIn/signOut usage goes through here
import {
    signIn as nextAuthSignIn,
    signOut as nextAuthSignOut,
} from "next-auth/react";
import { isSafeRelativePath } from "@moix197/helpers/src/safeRelativePath";

/**
 * Sign in with credentials (magic link flow).
 * Wraps next-auth's signIn so consumers never import next-auth/react directly.
 */
export async function credentialSignIn(params: {
    email: string;
    token: string;
    callbackUrl: string;
}) {
    return nextAuthSignIn("email-login", {
        email: params.email,
        token: params.token,
        callbackUrl: params.callbackUrl,
        redirect: false,
    });
}

/**
 * Sign in with Google OAuth.
 */
export async function googleSignIn(callbackUrl?: string | null) {
    return nextAuthSignIn("google", {
        callbackUrl: callbackUrl ?? undefined,
    });
}

/**
 * Sign out the current user.
 */
export async function authSignOut() {
    return nextAuthSignOut();
}

export const LOGIN_PATH = "/login";

/**
 * Login URL that returns to `currentPath` after sign-in. Only a same-origin,
 * path-only value is kept (the login page re-validates it with
 * `toSafeRelativePath`); anything else, or the login page itself, yields
 * plain `/login`.
 */
export function buildLoginUrl(currentPath: unknown): string {
    if (!isSafeRelativePath(currentPath)) return LOGIN_PATH;
    if (currentPath === LOGIN_PATH || currentPath.startsWith(`${LOGIN_PATH}?`) || currentPath.startsWith(`${LOGIN_PATH}/`)) {
        return LOGIN_PATH;
    }
    return `${LOGIN_PATH}?callbackUrl=${encodeURIComponent(currentPath)}`;
}

/**
 * Signs out after the server rejected the session (401 session_invalid:
 * banned, deleted or expired) and lands on the login page, which returns to
 * the current page after sign-in. Falls back to a hard navigation if the
 * sign-out request itself fails.
 */
export async function signOutToLogin(): Promise<void> {
    const loginUrl = buildLoginUrl(`${window.location.pathname}${window.location.search}`);
    try {
        await nextAuthSignOut({ redirectTo: loginUrl });
    } catch {
        window.location.assign(loginUrl);
    }
}
