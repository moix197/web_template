"use client";

import { useEffect, useState, useRef, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { credentialSignIn } from "@moix197/auth";
import { LoadingCont, SolidButton } from "@moix197/base-ui";
import { uiStrings, useLocale } from "@moix197/i18n";
import "@/config/languages";
import { toSafeRelativePath } from "@moix197/helpers";

function VerifyEmailContent() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const { locale } = useLocale();
    const [status, setStatus] = useState<"verifying" | "success" | "error">(
        "verifying"
    );
    const hasAttemptedSignIn = useRef(false);

    useEffect(() => {
        // Prevent double execution in React StrictMode
        if (hasAttemptedSignIn.current) return;
        hasAttemptedSignIn.current = true;

        const email = searchParams.get("email");
        const token = searchParams.get("token");
        const callbackUrl = toSafeRelativePath(
            searchParams.get("callbackUrl"),
            "/dashboard"
        );

        if (!email || !token) return;

        credentialSignIn({
            email,
            token,
            callbackUrl,
        }).then((result) => {
            if (result?.error) {
                setStatus("error");
            } else if (result?.ok) {
                setStatus("success");
                // Redirect after 1 second
                router.push(callbackUrl);
            }
        });
    }, [router, searchParams]); // hasAttemptedSignIn ref guard keeps sign-in to a single run

    return (
        <div className="min-h-screen flex items-center justify-center bg-gray-50">
            <div className="max-w-md w-full bg-secondary p-6 rounded-lg shadow-md text-center">
                {status === "verifying" && (
                    <>
                        <LoadingCont isLoading={true} />
                        <h1 className="text-2xl font-bold mt-4">
                            {uiStrings.auth.verifyingEmail[locale]}
                        </h1>
                        <p className="text-gray-600 mt-2">
                            {uiStrings.auth.pleaseWaitSigningIn[locale]}
                        </p>
                    </>
                )}

                {status === "success" && (
                    <>
                        <div className="text-green-600 mb-4">
                            <svg
                                className="w-16 h-16 mx-auto"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M5 13l4 4L19 7"
                                />
                            </svg>
                        </div>
                        <h1 className="text-2xl font-bold text-green-600">
                            {uiStrings.auth.emailVerified[locale]}
                        </h1>
                        <p className="text-gray-600 mt-2">
                            {uiStrings.auth.redirectingNow[locale]}
                        </p>
                    </>
                )}

                {status === "error" && (
                    <>
                        <div className="text-red-600 mb-4">
                            <svg
                                className="w-16 h-16 mx-auto"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M6 18L18 6M6 6l12 12"
                                />
                            </svg>
                        </div>
                        <h1 className="text-2xl font-bold text-red-600">
                            {uiStrings.auth.verificationFailed[locale]}
                        </h1>
                        <p className="text-gray-600 mt-2">{uiStrings.auth.invalidExpiredLink[locale]}</p>
                        <SolidButton
                            onClick={() => router.push("/login")}
                            className="mt-4"
                        >
                            {uiStrings.auth.backToLogin[locale]}
                        </SolidButton>
                    </>
                )}
            </div>
        </div>
    );
}

export default function VerifyEmailPage() {
    const { locale } = useLocale();
    return (
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><div>{uiStrings.auth.suspenseFallback[locale]}</div></div>}>
            <VerifyEmailContent />
        </Suspense>
    );
}
