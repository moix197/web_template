"use client";

/**
 * /auth/pwa-bridge-start?loginSessionId=<uuid>
 *
 * System-browser side of the PWA bridge. Opening this page never starts or
 * completes anything on its own (a link sent by someone else is harmless):
 *
 * - google, no session made inside this flow: explains the request and
 *   offers "Continue with Google" (a fresh sign-in is required even when the
 *   browser is already signed in; it returns here).
 * - google after that sign-in / gmail after the OAuth callback: states in
 *   plain words that another device or app is asking to sign in as (or to
 *   connect) <email>, and requires the user to TYPE the pairing code shown
 *   in the app before the Confirm button posts to
 *   `/api/auth/pwa-bridge/complete`.
 */
import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { googleSignIn } from "@moix197/auth";
import { SolidButton } from "@moix197/base-ui";
import InputText from "@moix197/forms/src/components/InputText";
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";
import "@/config/languages";

type BridgeContext =
    | { status: "loading" }
    | { status: "unavailable" }
    | { status: "pending"; provider: "google"; needsSignIn: true }
    | { status: "pending"; provider: "google" | "gmail"; needsSignIn?: false; email: string };

type CompleteStatus = "accepted" | "reauth_required" | "invalid_code" | "expired";

function PageShell({ children }: { children: React.ReactNode }) {
    return (
        <div className="min-h-screen flex items-center justify-center bg-fourth px-4">
            <div className="text-center max-w-sm w-full space-y-4">{children}</div>
        </div>
    );
}

function useBridgeContext(loginSessionId: string | null) {
    const [context, setContext] = useState<BridgeContext>(
        loginSessionId ? { status: "loading" } : { status: "unavailable" },
    );
    const reload = useCallback(() => {
        if (!loginSessionId) return;
        fetch(`/api/auth/pwa-bridge/context?loginSessionId=${encodeURIComponent(loginSessionId)}`, { cache: "no-store" })
            .then((res) => res.json())
            .then((data: BridgeContext) => setContext(data?.status === "pending" ? data : { status: "unavailable" }))
            .catch(() => setContext({ status: "unavailable" }));
    }, [loginSessionId]);
    useEffect(reload, [reload]);
    return { context, setContext, reload };
}

function PwaBridgeStartContent() {
    const router = useRouter();
    const { locale } = useLocale();
    const loginSessionId = useSearchParams().get("loginSessionId");
    const { context, setContext, reload } = useBridgeContext(loginSessionId);
    const [code, setCode] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const handleSignIn = useCallback(() => {
        if (!loginSessionId) return;
        googleSignIn(`/auth/pwa-bridge-start?loginSessionId=${encodeURIComponent(loginSessionId)}`);
    }, [loginSessionId]);

    const handleConfirm = useCallback(async () => {
        if (!loginSessionId || context.status !== "pending") return;
        setIsSubmitting(true);
        setError(null);
        const status = await fetch("/api/auth/pwa-bridge/complete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ loginSessionId, pairingCode: code }),
        })
            .then((res) => res.json())
            .then((data: { status?: CompleteStatus }) => data.status ?? "expired")
            .catch((): CompleteStatus => "expired");
        setIsSubmitting(false);

        if (status === "accepted") {
            const result = context.provider === "gmail" ? "?result=emailConnect=success" : "";
            router.replace(`/auth/pwa-bridge-done${result}`);
        } else if (status === "invalid_code") {
            setError(uiStrings.auth.pwaBridgeInvalidCode[locale]);
            reload();
        } else if (status === "reauth_required") {
            setContext({ status: "pending", provider: "google", needsSignIn: true });
        } else {
            setContext({ status: "unavailable" });
        }
    }, [loginSessionId, context, code, router, locale, reload, setContext]);

    if (context.status === "loading") {
        return <PageShell><p className="text-muted-foreground text-sm">{uiStrings.auth.suspenseFallback[locale]}</p></PageShell>;
    }

    if (context.status === "unavailable") {
        return <PageShell><p className="text-muted-foreground text-sm">{uiStrings.auth.pwaBridgeUnavailable[locale]}</p></PageShell>;
    }

    if (context.needsSignIn) {
        return (
            <PageShell>
                <p className="text-lg font-medium">{uiStrings.auth.pwaBridgeSignInTitle[locale]}</p>
                <p className="text-muted-foreground text-sm">{uiStrings.auth.pwaBridgeSignInIntro[locale]}</p>
                <SolidButton onClick={handleSignIn} className="w-full">
                    {uiStrings.auth.pwaBridgeContinueWithGoogle[locale]}
                </SolidButton>
            </PageShell>
        );
    }

    const body = context.provider === "gmail"
        ? uiStrings.auth.pwaBridgeConfirmGmailBody[locale]
        : uiStrings.auth.pwaBridgeConfirmSignInBody[locale];

    return (
        <PageShell>
            <p className="text-lg font-medium">{uiStrings.auth.pwaBridgeConfirmTitle[locale]}</p>
            <p className="text-sm">{interpolate(body, { email: context.email })}</p>
            <InputText
                value={code}
                setValue={setCode}
                name="pairingCode"
                label={uiStrings.auth.pwaBridgeCodeLabel[locale]}
                validation="text"
            />
            {error && <p className="text-sm text-red-600">{error}</p>}
            <SolidButton onClick={handleConfirm} isLoading={isSubmitting} disabled={!code.trim()} className="w-full">
                {uiStrings.auth.pwaBridgeConfirmButton[locale]}
            </SolidButton>
        </PageShell>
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
