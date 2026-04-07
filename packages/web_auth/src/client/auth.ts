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
    redirect?: boolean;
}) {
    return nextAuthSignIn("email-login", {
        email: params.email,
        token: params.token,
        callbackUrl: params.callbackUrl,
        redirect: params.redirect ?? false,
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
