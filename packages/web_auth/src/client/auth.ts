"use client";
// Internal wrapper — all next-auth/react signIn/signOut usage goes through here
import {
    signIn as nextAuthSignIn,
    signOut as nextAuthSignOut,
} from "next-auth/react";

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
 * Signs out after the server rejected the session (401 session_invalid:
 * banned, deleted or expired) and lands on the login page. Falls back to a
 * hard navigation if the sign-out request itself fails.
 */
export async function signOutToLogin(): Promise<void> {
    try {
        await nextAuthSignOut({ redirectTo: LOGIN_PATH });
    } catch {
        window.location.assign(LOGIN_PATH);
    }
}
