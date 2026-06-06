"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { SolidButton } from "@moix197/base-ui";
import { MP_PENDING_APPROVAL_KEY } from "@moix197/helpers";

/**
 * Payment cancelled/failed return page — MP sends the customer here when the
 * payment is abandoned or fails.
 *
 * Two-redirect sequencing cleanup (MercadoPago prorated upgrade — Option B):
 *   If the customer abandoned the proration Preference checkout, mp_pending_approval_url
 *   is still in sessionStorage. We clear it here so an abandoned proration payment
 *   does NOT silently proceed to PreApproval approval on a future success navigation.
 *
 * NOTE: The full round-trip needs MP sandbox validation in Phase 8.
 */

function PaymentCancelContent() {
    const router = useRouter();
    const hasChecked = useRef(false);

    useEffect(() => {
        // Prevent double execution in React StrictMode
        if (hasChecked.current) return;
        hasChecked.current = true;

        // Clear any pending approval URL so an abandoned proration charge
        // cannot silently resume to PreApproval approval in a later session.
        sessionStorage.removeItem(MP_PENDING_APPROVAL_KEY);
    }, []);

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
                                d="M6 18L18 6M6 6l12 12"
                            />
                        </svg>
                    </div>
                </div>

                <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">
                    Payment cancelled
                </h1>
                <p className="text-gray-600 dark:text-gray-400 mb-8">
                    Your payment was not completed. No charges have been made.
                    You can try again whenever you are ready.
                </p>

                <div className="space-y-3">
                    <SolidButton
                        onClick={() => router.back()}
                        className="w-full"
                    >
                        Go back
                    </SolidButton>
                    <SolidButton
                        onClick={() => router.push("/dashboard")}
                        className="w-full !bg-gray-100 !text-gray-700 hover:!bg-gray-200 dark:!bg-gray-700 dark:!text-gray-200"
                    >
                        Go to dashboard
                    </SolidButton>
                </div>
            </div>
        </div>
    );
}

export default function PaymentCancelPage() {
    return <PaymentCancelContent />;
}
