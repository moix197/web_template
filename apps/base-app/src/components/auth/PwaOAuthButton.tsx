"use client";

/**
 * PwaOAuthButton — Google sign-in button that adapts to PWA standalone mode.
 *
 * In standalone mode (PWA added to home screen):
 *   1. Calls `POST /api/auth/pwa-bridge/create` to get a server-generated
 *      `loginSessionId`.
 *   2. Opens the system browser to `/auth/pwa-bridge-start?loginSessionId=X`,
 *      which auto-triggers Google OAuth with a callbackUrl that routes back
 *      to the bridge complete endpoint.
 *   3. Polls `GET /api/auth/pwa-bridge/poll?loginSessionId=X` every 2 s.
 *   4. When poll returns `status: "accepted"`, the response includes a
 *      `Set-Cookie` header with the session — navigates to `callbackUrl`.
 *
 * In normal browser mode:
 *   Falls back to the standard `googleSignIn()` redirect (unchanged UX).
 *
 * Accepts `callbackUrl` and optional `onError` callback. No business logic
 * beyond the auth polling flow.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { isPwaStandaloneMode, RequestStatusValues } from "@moix197/helpers";
import { googleSignIn } from "@moix197/auth";
import { useNotificationActions } from "@moix197/notifications";
import { SolidButton } from "@moix197/base-ui";
import { FcGoogle } from "@react-icons/all-files/fc/FcGoogle";
import { uiStrings, useLocale } from "@moix197/i18n";

const STATUS_ACCEPTED = RequestStatusValues[1]; // "accepted"

/** Maximum number of poll attempts before giving up (75 * 2s = 150s). */
const MAX_POLL_ATTEMPTS = 75;
/** Interval between polls in milliseconds. */
const POLL_INTERVAL_MS = 2_000;

type PwaOAuthButtonProps = {
    callbackUrl: string;
    onError?: (error: string) => void;
};

export function PwaOAuthButton({ callbackUrl, onError }: PwaOAuthButtonProps) {
    const router = useRouter();
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();
    const [isPolling, setIsPolling] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pollCountRef = useRef(0);
    const abortedRef = useRef(false);

    // Clean up polling on unmount
    useEffect(() => {
        return () => {
            abortedRef.current = true;
            if (pollTimerRef.current) {
                clearTimeout(pollTimerRef.current);
                pollTimerRef.current = null;
            }
        };
    }, []);

    const handleError = useCallback(
        (message: string) => {
            setIsPolling(false);
            setIsLoading(false);
            if (onError) {
                onError(message);
            }
            showNotification({ type: "error", message });
        },
        [onError, showNotification],
    );

    /**
     * Poll the bridge session status until accepted or expired.
     */
    const startPolling = useCallback(
        (loginSessionId: string) => {
            pollCountRef.current = 0;
            abortedRef.current = false;

            function poll() {
                if (abortedRef.current) return;

                if (pollCountRef.current >= MAX_POLL_ATTEMPTS) {
                    handleError(uiStrings.auth.signInSessionExpired[locale]);
                    return;
                }

                pollCountRef.current += 1;

                fetch(
                    `/api/auth/pwa-bridge/poll?loginSessionId=${encodeURIComponent(loginSessionId)}`,
                )
                    .then((res) => {
                        if (abortedRef.current) return;

                        if (res.status === 404) {
                            // Session not found or already consumed — treat as expired
                            handleError(uiStrings.auth.signInSessionExpired[locale]);
                            return;
                        }

                        return res.json().then((data) => {
                            if (abortedRef.current) return;

                            if (data.status === STATUS_ACCEPTED) {
                                // Session accepted — cookie is set via Set-Cookie header
                                setIsPolling(false);
                                setIsLoading(false);
                                router.push(callbackUrl);
                                return;
                            }

                            // Still pending — schedule next poll
                            pollTimerRef.current = setTimeout(poll, POLL_INTERVAL_MS);
                        });
                    })
                    .catch(() => {
                        if (abortedRef.current) return;
                        // Network error — schedule retry (don't fail immediately)
                        pollTimerRef.current = setTimeout(poll, POLL_INTERVAL_MS);
                    });
            }

            poll();
        },
        [callbackUrl, handleError, router, locale],
    );

    /**
     * PWA standalone mode: create bridge session, open system browser, start polling.
     */
    const handlePwaSignIn = useCallback(async () => {
        setIsLoading(true);

        // Open a blank window synchronously to preserve the user-gesture context.
        // Doing this after an `await` would lose the gesture and get popup-blocked.
        const popup = window.open("", "_blank");

        try {
            const res = await fetch("/api/auth/pwa-bridge/create", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ provider: "google" }),
            });

            if (!res.ok) {
                popup?.close();
                const data = await res.json().catch(() => ({}));
                handleError(data.message || uiStrings.auth.failedToStartSignIn[locale]);
                return;
            }

            const { loginSessionId } = await res.json();

            if (!loginSessionId) {
                popup?.close();
                handleError(uiStrings.auth.failedToStartSignIn[locale]);
                return;
            }

            // Navigate the already-opened popup to the bridge start page
            const startUrl = `/auth/pwa-bridge-start?loginSessionId=${encodeURIComponent(loginSessionId)}`;
            if (popup) {
                popup.location = startUrl;
            } else {
                // Fallback if popup was blocked despite the synchronous open
                window.open(startUrl, "_blank");
            }

            // Start polling for completion
            setIsPolling(true);
            startPolling(loginSessionId);
        } catch {
            popup?.close();
            handleError(uiStrings.auth.failedToStartSignIn[locale]);
        }
    }, [handleError, startPolling, locale]);

    /**
     * Normal browser mode: standard Google OAuth redirect.
     */
    const handleBrowserSignIn = useCallback(async () => {
        setIsLoading(true);
        await googleSignIn(callbackUrl);
    }, [callbackUrl]);

    const handleClick = useCallback(() => {
        if (isPwaStandaloneMode()) {
            handlePwaSignIn();
        } else {
            handleBrowserSignIn();
        }
    }, [handlePwaSignIn, handleBrowserSignIn]);

    if (isPolling) {
        return (
            <SolidButton
                disabled
                className="!bg-white !text-gray-700 border border-gray-300 !normal-case font-medium w-full"
            >
                <FcGoogle className="h-5 w-5 mr-2" />
                {uiStrings.auth.waitingForSignIn[locale]}
            </SolidButton>
        );
    }

    return (
        <SolidButton
            onClick={handleClick}
            isLoading={isLoading}
            className="!bg-white !text-gray-700 border border-gray-300 hover:!bg-gray-50 !normal-case font-medium"
        >
            <FcGoogle className="h-5 w-5 mr-2" />
            {uiStrings.auth.signInWithGoogle[locale]}
        </SolidButton>
    );
}
