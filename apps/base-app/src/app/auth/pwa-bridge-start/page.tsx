"use client";

/**
 * /auth/pwa-bridge-start?loginSessionId=<uuid>
 *
 * Thin entry page opened by the PWA in the system browser. On mount, it
 * auto-triggers `googleSignIn()` with a callbackUrl that routes the
 * post-OAuth redirect to `/api/auth/pwa-bridge/complete?loginSessionId=X`.
 *
 * This page runs ONLY in the system browser — never in the PWA itself.
 * After Google OAuth completes, NextAuth sets the JWT cookie and redirects
 * to the complete endpoint, which stores the session token in the bridge
 * doc and redirects to `/auth/pwa-bridge-done`.
 */
import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { googleSignIn } from "@moix197/auth";
import { Suspense } from "react";
import { uiStrings, useLocale } from "@moix197/i18n";

function PwaBridgeStartContent() {
    const searchParams = useSearchParams();
    const { locale } = useLocale();
    const loginSessionId = searchParams.get("loginSessionId");
    const triggered = useRef(false);

    useEffect(() => {
        if (triggered.current) return;
        if (!loginSessionId) return;

        triggered.current = true;

        const callbackUrl = `/api/auth/pwa-bridge/complete?loginSessionId=${encodeURIComponent(loginSessionId)}`;
        googleSignIn(callbackUrl);
    }, [loginSessionId]);

    if (!loginSessionId) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-fourth px-4">
                <p className="text-muted-foreground text-sm">
                    {uiStrings.auth.missingSessionIdentifier[locale]}
                </p>
            </div>
        );
    }

    return (
        <div className="min-h-screen flex items-center justify-center bg-fourth px-4">
            <div className="text-center">
                <p className="text-lg font-medium mb-2">{uiStrings.auth.redirectingToGoogle[locale]}</p>
                <p className="text-muted-foreground text-sm">
                    {uiStrings.auth.pleaseWaitSigningIn[locale]}
                </p>
            </div>
        </div>
    );
}

export default function PwaBridgeStartPage() {
    return (
        <Suspense
            fallback={
                <div className="min-h-screen flex items-center justify-center bg-fourth px-4">
                    <p className="text-muted-foreground text-sm">Loading...</p>
                </div>
            }
        >
            <PwaBridgeStartContent />
        </Suspense>
    );
}
