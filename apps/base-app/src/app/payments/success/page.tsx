"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { SolidButton } from "@moix197/base-ui";
import {
    MP_PENDING_APPROVAL_KEY,
    MP_PENDING_APPROVAL_TTL_MS,
    readProperty,
    readPropertyStrict,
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
 * Allowed base hosts for the resumed approval URL. A URL is valid only if its
 * hostname EXACTLY equals one of these, or is a subdomain (ends with "." + host).
 * NOTE: match exact-or-dot-suffix only — a bare `endsWith("mercadopago.com")`
 * would wrongly accept `evilmercadopago.com`.
 */
const MP_ALLOWED_HOSTS = [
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
        return MP_ALLOWED_HOSTS.some(
            (h) => host === h || host.endsWith("." + h)
        );
    } catch {
        return false;
    }
}

type SuccessState = "redirecting" | "success" | "stale" | "invalid";

type ApprovalDecision = {
    state: SuccessState;
    hasEntry: boolean;
    url?: string;
};

// Pure decision from the pending-approval entry; side effects (clearing the
// key, redirecting) happen in the effect below.
function readApprovalDecision(): ApprovalDecision {
    const raw = sessionStorage.getItem(MP_PENDING_APPROVAL_KEY);

    if (!raw) {
        // Leg 2 or non-prorated: no pending entry → show normal success.
        return { state: "success", hasEntry: false };
    }

    // sessionStorage JSON: read field by field (a `null` value throws on `ts`, as before).
    let entry: unknown;
    try {
        entry = JSON.parse(raw);
    } catch {
        // Unparseable value — treat as invalid (consistent with the
        // host-allowlist failure branch below).
        return { state: "invalid", hasEntry: true };
    }

    // Stale-entry guard: if the entry is older than the TTL, show normal success.
    const ageMs = Date.now() - Number(readPropertyStrict(entry, "ts") ?? 0);
    if (ageMs > MP_PENDING_APPROVAL_TTL_MS) {
        return { state: "stale", hasEntry: true };
    }

    // Open-redirect guard: validate the URL before navigating.
    const url = readProperty(entry, "url");
    if (typeof url !== "string" || !isMpApprovalUrlSafe(url)) {
        // Tampered or unexpected URL — do not redirect; show error fallback.
        return { state: "invalid", hasEntry: true };
    }

    // Leg 1 complete: prorated charge paid; continue to the PreApproval URL.
    return { state: "redirecting", hasEntry: true, url };
}

const subscribeNoop = () => () => {};

function PaymentSuccessContent() {
    // sessionStorage only exists on the client: render nothing on the server and
    // during hydration (avoids a flash of wrong content), then the real page.
    const isClient = useSyncExternalStore(
        subscribeNoop,
        () => true,
        () => false,
    );

    return isClient ? <PaymentSuccessResolved /> : null;
}

function PaymentSuccessResolved() {
    const router = useRouter();
    const [decision] = useState(readApprovalDecision);
    const uiState = decision.state;

    useEffect(() => {
        if (!decision.hasEntry) return;

        // Always remove the key so it cannot be re-used on any subsequent visit.
        // Idempotent, so safe under React StrictMode's double effect.
        sessionStorage.removeItem(MP_PENDING_APPROVAL_KEY);

        if (decision.url) {
            window.location.href = decision.url;
        }
    }, [decision]);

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
