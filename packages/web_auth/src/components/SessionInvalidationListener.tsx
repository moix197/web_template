"use client";
import { useEffect } from "react";
import { setSessionInvalidHandler } from "@moix197/base-ui";
import { signOutToLogin } from "../client/auth";

/**
 * Mount once inside an authenticated layout. While mounted, any API response
 * answered with 401 `session_invalid` through the shared fetch helpers
 * (`getCall` / `postCall`, hence `useDashboardData`) signs the user out and
 * redirects to the login page, once per page load. Renders nothing.
 */
export function SessionInvalidationListener({
    onSessionInvalid = signOutToLogin,
}: {
    onSessionInvalid?: () => void | Promise<void>;
}) {
    useEffect(() => {
        setSessionInvalidHandler(() => {
            void onSessionInvalid();
        });
        return () => setSessionInvalidHandler(null);
    }, [onSessionInvalid]);

    return null;
}
