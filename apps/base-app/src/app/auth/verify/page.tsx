"use client";

import { useEffect, useState, useRef, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { LoadingCont } from "@moix197/base-ui";

function VerifyEmailContent() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const [status, setStatus] = useState<"verifying" | "success" | "error">(
        "verifying"
    );
    const [errorMessage, setErrorMessage] = useState("");
    const hasAttemptedSignIn = useRef(false);

    useEffect(() => {
        // Prevent double execution in React StrictMode
        if (hasAttemptedSignIn.current) return;
        hasAttemptedSignIn.current = true;

        const email = searchParams.get("email");
        const token = searchParams.get("token");
        const callbackUrl = searchParams.get("callbackUrl") || "/dashboard";

        if (!email || !token || !callbackUrl) return;

        signIn("email-login", {
            email,
            token,
            callbackUrl,
            redirect: false,
        }).then((result) => {
            if (result?.error) {
                setStatus("error");
                setErrorMessage(
                    "Invalid or expired link. Please request a new one."
                );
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
                            Verifying your email...
                        </h1>
                        <p className="text-gray-600 mt-2">
                            Please wait while we sign you in.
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
                            Email Verified!
                        </h1>
                        <p className="text-gray-600 mt-2">
                            Redirecting you now...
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
                            Verification Failed
                        </h1>
                        <p className="text-gray-600 mt-2">{errorMessage}</p>
                        <button
                            onClick={() => router.push("/login")}
                            className="mt-4 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
                        >
                            Back to Login
                        </button>
                    </>
                )}
            </div>
        </div>
    );
}

export default function VerifyEmailPage() {
    return (
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><div>Loading...</div></div>}>
            <VerifyEmailContent />
        </Suspense>
    );
}
