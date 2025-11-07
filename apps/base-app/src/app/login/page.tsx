"use client";

import { LogInButton } from "@moix197/auth";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import InputText from "@moix197/forms/src/components/InputText";
import { SolidButton } from "@moix197/base-ui";

function LoginContent() {
    const searchParams = useSearchParams();
    const callbackUrl = searchParams.get("callbackUrl");
    const [email, setEmail] = useState("");
    const [emailSent, setEmailSent] = useState(false);
    const [isLoading, setIsLoading] = useState(false);

    const handleEmailLogin = async () => {
        if (!email) return;

        setIsLoading(true);
        try {
            const response = await fetch("/api/auth/send-magic-link", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    email,
                    callbackUrl: callbackUrl || "/dashboard",
                }),
            });

            const data = await response.json();

            if (response.ok) {
                setEmailSent(true);
            } else {
                console.error("Error sending magic link:", data.error);
                console.log(data.error || "Failed to send magic link");
            }
        } catch (error) {
            console.error("Error sending magic link:", error);
            console.log("Failed to send magic link. Please try again.");
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-gray-50">
            <div className="max-w-md w-full bg-secondary p-6 rounded-lg shadow-md">
                <h1 className="text-2xl font-bold text-center mb-6">Login</h1>

                {emailSent ? (
                    <div className="text-center">
                        <p className="text-green-600 mb-2 font-semibold">
                            Check your email!
                        </p>
                        <p className="text-sm text-gray-600">
                            We sent a magic link to <strong>{email}</strong>
                        </p>
                        <p className="text-xs text-gray-500 mt-2">
                            The link expires in 24 hours.
                        </p>
                        <button
                            onClick={() => setEmailSent(false)}
                            className="text-blue-600 text-sm mt-4 hover:underline"
                        >
                            Try a different email
                        </button>
                    </div>
                ) : (
                    <>
                        <InputText
                            value={email}
                            setValue={setEmail}
                            name="email"
                            label="Email"
                            placeholder="you@example.com"
                            validation="email"
                        />
                        <SolidButton
                            onClick={handleEmailLogin}
                            className="w-full mb-4 mt-4"
                            isLoading={isLoading}
                        >
                            Send magic link
                        </SolidButton>

                        <div className="relative my-6">
                            <div className="absolute inset-0 flex items-center">
                                <div className="w-full border-t border-gray-300"></div>
                            </div>
                            <div className="relative flex justify-center text-sm">
                                <span className="px-2 bg-secondary text-gray-500">
                                    OR
                                </span>
                            </div>
                        </div>

                        <LogInButton callbackUrl={callbackUrl}></LogInButton>
                    </>
                )}
            </div>
        </div>
    );
}

export default function LoginPage() {
    return (
        <Suspense fallback={<div>Loading...</div>}>
            <LoginContent />
        </Suspense>
    );
}
