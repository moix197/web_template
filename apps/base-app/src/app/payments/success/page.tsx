"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SolidButton } from "@moix197/base-ui";
import {
    MP_PENDING_APPROVAL_KEY,
    MP_PENDING_APPROVAL_TTL_MS,
    type MpPendingApprovalEntry,
} from "@moix197/helpers";

/**
 * Payment return page — MP sends the customer here after both checkout legs.
 *
 * Two-redirect sequencing (MercadoPago prorated upgrade — Option B):
 *   Leg 1 (proration Preference back_url): sessionStorage holds mp_pending_approval_url
 *     as a JSON object { url, ts }. On mount we parse it; if present and not stale
 *     (< 15 min) we clear it and redirect to the PreApproval approval URL so the
 *     customer continues to approve the recurring subscription.
 *   Leg 2 (PreApproval back_url) or non-prorated: no key in storage (or stale) → show
 *     success UI.
 *
 * TTL guard: entries older than MP_PENDING_APPROVAL_TTL_MS (15 min) are treated as
 *   stale — the key is removed and normal success UI is shown. This prevents a tab
 *   left abandoned at MP checkout from resuming on a later, unrelated success visit.
 *
 * Open-redirect guard: the resumed URL is validated against an allowlist of known
 *   MercadoPago / MercadoLibre hostnames before any navigation. Tampered values are
 *   discarded and normal success UI is rendered.
 *
 * NOTE: The full round-trip (Preference payment → back_url → PreApproval approval →
 * back_url) needs MP sandbox validation in Phase 8 before going to production.
 */

/**
 * Allowed top-level domains for the resumed approval URL.
 * A URL is valid only if its hostname ends with one of these suffixes.
 */
const MP_ALLOWED_HOST_SUFFIXES = [
    ".mercadopago.com",
    ".mercadopago.com.ar",
    ".mercadopago.com.br",
    ".mercadopago.com.co",
    ".mercadopago.com.mx",
    ".mercadopago.com.pe",
    ".mercadopago.com.uy",
    ".mercadopago.com.ve",
    ".mercadopago.cl",
    ".mercadolibre.com",
    // Exact matches (no subdomain)
    "mercadopago.com",
    "mercadopago.com.ar",
    "mercadopago.com.br",
    "mercadopago.com.co",
    "mercadopago.com.mx",
    "mercadopago.com.pe",
    "mercadopago.com.uy",
    "mercadopago.com.ve",
    "mercadopago.cl",
    "mercadolibre.com",
];

function isMpApprovalUrlSafe(raw: string): boolean {
    try {
        const parsed = new URL(raw);
        if (parsed.protocol !== "https:") return false;
        const host = parsed.hostname.toLowerCase();
        return MP_ALLOWED_HOST_SUFFIXES.some(
            (suffix) => host === suffix || host.endsWith(suffix)
        );
    } catch {
        return false;
    }
}

type SuccessState = "checking" | "redirecting" | "success" | "stale" | "invalid";

function PaymentSuccessContent() {
    const router = useRouter();
    const [uiState, setUiState] = useState<SuccessState>("checking");
    const hasChecked = useRef(false);

    useEffect(() => {
        // Prevent double execution in React StrictMode
        if (hasChecked.current) return;
        hasChecked.current = true;

        const raw = sessionStorage.getItem(MP_PENDING_APPROVAL_KEY);

        if (!raw) {
            // Leg 2 or non-prorated: no pending entry → show normal success.
            setUiState("success");
            return;
        }

        // Always remove the key so it cannot be re-used on any subsequent visit.
        sessionStorage.removeItem(MP_PENDING_APPROVAL_KEY);

        let entry: MpPendingApprovalEntry | null = null;
        try {
            entry = JSON.parse(raw) as MpPendingApprovalEntry;
        } catch {
            // Unparseable value — treat as invalid.
            setUiState("success");
            return;
        }

        // Stale-entry guard: if the entry is older than the TTL, show normal success.
        const ageMs = Date.now() - (entry.ts ?? 0);
        if (ageMs > MP_PENDING_APPROVAL_TTL_MS) {
            setUiState("stale");
            return;
        }

        // Open-redirect guard: validate the URL before navigating.
        if (!isMpApprovalUrlSafe(entry.url)) {
            // Tampered or unexpected URL — do not redirect; show error fallback.
            setUiState("invalid");
            return;
        }

        // Leg 1 complete: prorated charge paid.
        // Redirect to the PreApproval approval URL.
        setUiState("redirecting");
        window.location.href = entry.url;
    }, []);

    if (uiState === "checking") {
        // Brief blank while useEffect runs (avoids flash of wrong content).
        return null;
    }

    if (uiState === "redirecting") {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
                <div className="max-w-md w-full bg-white dark:bg-gray-800 p-8 rounded-xl shadow-md text-center">
                    <div className="mb-4">
                        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 mx-auto" />
                    </div>
                    <h1 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">
                        Redirecting to subscription approval...
                    </h1>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                        Please wait while we redirect you to complete your
                        subscription.
                    </p>
                </div>
            </div>
        );
    }

    if (uiState === "invalid") {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
                <div className="max-w-md w-full bg-white dark:bg-gray-800 p-8 rounded-xl shadow-md text-center">
                    <div className="mb-6">
                        <div className="w-16 h-16 bg-yellow-100 dark:bg-yellow-900 rounded-full flex items-center justify-center mx-auto">
                            <svg
                                className="w-8 h-8 text-yellow-600 dark:text-yellow-400"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                                aria-hidden="true"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M12 9v2m0 4h.01M12 3a9 9 0 100 18A9 9 0 0012 3z"
                                />
                            </svg>
                        </div>
                    </div>
                    <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">
                        Payment processed
                    </h1>
                    <p className="text-gray-600 dark:text-gray-400 mb-8">
                        Your payment was received. Please return to your
                        dashboard to check your subscription status.
                    </p>
                    <SolidButton
                        onClick={() => router.push("/dashboard")}
                        className="w-full"
                    >
                        Go to dashboard
                    </SolidButton>
                </div>
            </div>
        );
    }

    // "success" and "stale" both render the normal success UI.
    return (
        <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
            <div className="max-w-md w-full bg-white dark:bg-gray-800 p-8 rounded-xl shadow-md text-center">
                <div className="mb-6">
                    <div className="w-16 h-16 bg-green-100 dark:bg-green-900 rounded-full flex items-center justify-center mx-auto">
                        <svg
                            className="w-8 h-8 text-green-600 dark:text-green-400"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                        >
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M5 13l4 4L19 7"
                            />
                        </svg>
                    </div>
                </div>

                <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">
                    Payment successful
                </h1>
                <p className="text-gray-600 dark:text-gray-400 mb-8">
                    Your subscription is being activated. This may take a moment
                    to reflect in your account.
                </p>

                <SolidButton
                    onClick={() => router.push("/dashboard")}
                    className="w-full"
                >
                    Go to dashboard
                </SolidButton>
            </div>
        </div>
    );
}

export default function PaymentSuccessPage() {
    return <PaymentSuccessContent />;
}
