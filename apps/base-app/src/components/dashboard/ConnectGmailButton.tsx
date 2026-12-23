"use client";

/**
 * ConnectGmailButton — Gmail OAuth connect button that adapts to PWA standalone mode.
 *
 * In standalone mode (PWA added to home screen):
 *   1. Calls `GET /api/email/connect/gmail?pwa=1` → OAuth `authUrl` plus the
 *      bridge `loginSessionId`, `pollSecret` (memory only) and `pairingCode`.
 *   2. Opens the system browser to the OAuth `authUrl` and shows the pairing
 *      code; after consenting, the user types it on the browser confirm page.
 *   3. Polls `POST /api/email/connect/gmail/claim` (authenticated, same user
 *      that started the connect) every 2 s; the integration is activated by
 *      that claim, never by the browser alone.
 *   4. On `status: "accepted"`, calls `onSuccess()` and shows a
 *      "Gmail connected!" notification — no navigation.
 *
 * In normal browser mode:
 *   Calls `GET /api/email/connect/gmail` and redirects to the returned `authUrl`
 *   (standard OAuth redirect, unchanged UX).
 *
 * Accepts `onSuccess` callback and optional `tenantId`. No business logic beyond
 * flow control. No redirects or DOM manipulation.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { isPwaStandaloneMode, readProperty, RequestStatusValues } from "@moix197/helpers";
import { useNotificationActions } from "@moix197/notifications";
import { SolidButton } from "@moix197/base-ui";
import { uiStrings, useLocale } from "@moix197/i18n";
import { PwaPairingCode } from "@/components/auth/PwaPairingCode";

const STATUS_ACCEPTED = RequestStatusValues[1]; // "accepted"

/** Maximum number of poll attempts before giving up (75 * 2s = 150s). */
const MAX_POLL_ATTEMPTS = 75;
/** Interval between polls in milliseconds. */
const POLL_INTERVAL_MS = 2_000;

type ConnectGmailButtonProps = {
    tenantId: string;
    onSuccess: () => void;
    onError?: (error: string) => void;
    children?: React.ReactNode;
};

type BridgeHandle = { loginSessionId: string; pollSecret: string };

/** `body.message` when it is non-empty text, else `fallback`. */
function errorMessageOr(body: unknown, fallback: string): string {
    const message = readProperty(body, "message");
    return typeof message === "string" && message ? message : fallback;
}

export function ConnectGmailButton({
    tenantId,
    onSuccess,
    onError,
    children,
}: ConnectGmailButtonProps) {
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();
    const [pairingCode, setPairingCode] = useState<string | null>(null);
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
            setPairingCode(null);
            setIsLoading(false);
            if (onError) {
                onError(message);
            }
            showNotification({ type: "error", message });
        },
        [onError, showNotification],
    );

    /**
     * Poll the claim endpoint until accepted or expired.
     * On completion calls `onSuccess()` — does NOT navigate.
     */
    const startPolling = useCallback(
        (bridge: BridgeHandle) => {
            pollCountRef.current = 0;
            abortedRef.current = false;

            function poll() {
                if (abortedRef.current) return;

                if (pollCountRef.current >= MAX_POLL_ATTEMPTS) {
                    handleError(uiStrings.auth.gmailConnectSessionExpired[locale]);
                    return;
                }

                pollCountRef.current += 1;

                fetch(`/api/email/connect/gmail/claim?tenantId=${encodeURIComponent(tenantId)}`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(bridge),
                })
                    .then((res) => {
                        if (abortedRef.current) return;

                        if (res.status === 404) {
                            handleError(uiStrings.auth.gmailConnectSessionExpired[locale]);
                            return;
                        }

                        return res.json().then((data: unknown) => {
                            if (abortedRef.current) return;

                            if (readProperty(data, "status") === STATUS_ACCEPTED) {
                                setPairingCode(null);
                                setIsLoading(false);
                                showNotification({
                                    type: "success",
                                    message: uiStrings.auth.gmailConnected[locale],
                                });
                                onSuccess();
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
        [tenantId, handleError, onSuccess, showNotification, locale],
    );

    /**
     * PWA standalone mode: create bridge session, open system browser, start polling.
     */
    const handlePwaConnect = useCallback(async () => {
        setIsLoading(true);

        // Open a blank window synchronously to preserve the user-gesture context.
        // Doing this after an `await` would lose the gesture and get popup-blocked.
        const popup = window.open("", "_blank");

        try {
            const res = await fetch(
                `/api/email/connect/gmail?pwa=1&tenantId=${encodeURIComponent(tenantId)}`,
            );

            if (!res.ok) {
                popup?.close();
                const data: unknown = await res.json().catch(() => ({}));
                handleError(errorMessageOr(data, uiStrings.auth.failedToStartGmailConnect[locale]));
                return;
            }

            const body: unknown = await res.json();
            const created = readProperty(body, "data");
            const authUrl = readProperty(created, "authUrl");
            const loginSessionId = readProperty(created, "loginSessionId");
            const pollSecret = readProperty(created, "pollSecret");
            const code = readProperty(created, "pairingCode");

            if (
                typeof authUrl !== "string" || !authUrl ||
                typeof loginSessionId !== "string" || !loginSessionId ||
                typeof pollSecret !== "string" || !pollSecret ||
                typeof code !== "string" || !code
            ) {
                popup?.close();
                handleError(uiStrings.auth.failedToStartGmailConnect[locale]);
                return;
            }

            // Navigate the already-opened popup to the OAuth URL
            if (popup) {
                popup.location = authUrl;
            } else {
                // Fallback if popup was blocked despite the synchronous open
                window.open(authUrl, "_blank");
            }

            // Show the code the user must type in the browser, then poll the claim
            setPairingCode(code);
            startPolling({ loginSessionId, pollSecret });
        } catch {
            popup?.close();
            handleError(uiStrings.auth.failedToStartGmailConnect[locale]);
        }
    }, [tenantId, handleError, startPolling, locale]);

    /**
     * Normal browser mode: fetch auth URL and redirect directly.
     */
    const handleBrowserConnect = useCallback(async () => {
        setIsLoading(true);

        try {
            const res = await fetch(
                `/api/email/connect/gmail?tenantId=${encodeURIComponent(tenantId)}`,
            );

            if (!res.ok) {
                const data: unknown = await res.json().catch(() => ({}));
                handleError(errorMessageOr(data, uiStrings.auth.failedToStartGmailConnect[locale]));
                return;
            }

            const body: unknown = await res.json();
            const authUrl = readProperty(readProperty(body, "data"), "authUrl");

            if (typeof authUrl !== "string" || !authUrl) {
                handleError(uiStrings.auth.failedToStartGmailConnect[locale]);
                return;
            }

            window.location.href = authUrl;
        } catch {
            handleError(uiStrings.auth.failedToStartGmailConnect[locale]);
        }
    }, [tenantId, handleError, locale]);

    const handleClick = useCallback(() => {
        if (isPwaStandaloneMode()) {
            handlePwaConnect();
        } else {
            handleBrowserConnect();
        }
    }, [handlePwaConnect, handleBrowserConnect]);

    if (pairingCode) {
        return (
            <div>
                <SolidButton disabled>
                    {uiStrings.auth.waitingForGmail[locale]}
                </SolidButton>
                <PwaPairingCode code={pairingCode} />
            </div>
        );
    }

    return (
        <SolidButton onClick={handleClick} isLoading={isLoading}>
            {children ?? uiStrings.auth.connectGmail[locale]}
        </SolidButton>
    );
}
