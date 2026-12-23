"use client";

import { useState } from "react";
import { PayPalButton } from "@moix197/base-ui";
import { useNotificationActions } from "@moix197/notifications";
import { useDashboardData } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";
import { PayPalScriptProvider } from "@paypal/react-paypal-js";
import { readProperty } from "@moix197/helpers";
import type { DashboardItem } from "@moix197/dashboard";

/** A `system.plans` row as this page reads it (fetched rows, declared shape). */
type PlanRow = DashboardItem & {
    name?: string;
    price?: number | string;
    totalPrice?: number | string;
    currency?: string;
};

/** A `system.merchantAccounts` row as this page reads it (fetched rows, declared shape). */
type MerchantAccountRow = DashboardItem & {
    mode?: string;
    /** A PayPal merchant account always stores its client id. */
    credentials: { pp_client_id: string };
};

/** Outcome shown (as JSON) under the test button. */
type PaymentTestResult =
    | { success: true; orderId: string }
    | { success: false; error: unknown };

export default function TestPayPalPage() {
    const { showNotification } = useNotificationActions();
    const { activeTenant } = useTenantData();
    const [result, setResult] = useState<PaymentTestResult | null>(null);
    const [plans, setPlans] = useState<PlanRow[] | null>(null);
    const [merchantAccounts, setMerchantAccounts] = useState<MerchantAccountRow[] | null>(null);

    // Fetch test data using existing hooks
    useDashboardData("system.plans", setPlans, false, null);
    useDashboardData(
        "system.merchantAccounts",
        setMerchantAccounts,
        false,
        null
    );

    const testPlan = plans?.[0];
    const testMerchantAccount = merchantAccounts?.[0];
    const testPlanId = testPlan?._id;
    const testMerchantAccountId = testMerchantAccount?._id;

    const handleSuccess = (orderId: string) => {
        setResult({ success: true, orderId });
        showNotification({
            err: false,
            message: `Payment approved! Order ID: ${orderId}`,
        });
    };

    const handleError = (error: unknown) => {
        const message = readProperty(error, "message");
        setResult({ success: false, error: message || error });
        showNotification({
            err: true,
            message: `Payment failed: ${message || "Unknown error"}`,
        });
    };

    const handleCancel = () => {
        showNotification({
            err: false,
            message: "Payment cancelled by user",
        });
    };

    if (!testPlan || !testMerchantAccount || !testPlanId || !testMerchantAccountId) {
        return (
            <div className="p-8">
                <h1 className="text-2xl font-bold mb-4">PayPal Payment Test</h1>
                <div className="bg-yellow-50 border border-yellow-200 rounded p-4">
                    <p className="font-bold mb-2">Loading test data...</p>
                    {!testPlanId && (
                        <p className="text-sm">
                            ⚠️ Need at least one Plan in your tenant
                        </p>
                    )}
                    {!testMerchantAccountId && (
                        <p className="text-sm">
                            ⚠️ Need a PayPal merchant account configured
                        </p>
                    )}
                </div>
            </div>
        );
    }

    return (
        <div className="p-8 max-w-4xl">
            <h1 className="text-2xl font-bold mb-6">PayPal Payment Test</h1>

            <div className="bg-blue-50 border border-blue-200 rounded p-4 mb-6">
                <h2 className="font-bold mb-2">Test Configuration</h2>
                <div className="text-sm space-y-1">
                    <p>
                        <strong>Plan:</strong> {testPlan.name}
                    </p>
                    <p>
                        <strong>Price:</strong> $
                        {testPlan.totalPrice || testPlan.price}{" "}
                        {testPlan.currency || "USD"}
                    </p>
                    <p>
                        <strong>Merchant Account:</strong>{" "}
                        {testMerchantAccount.credentials.pp_client_id?.substring(
                            0,
                            20
                        )}
                        ...
                    </p>
                    <p>
                        <strong>Mode:</strong>{" "}
                        {testMerchantAccount.mode || "sandbox"}
                    </p>
                </div>
            </div>

            <div className="bg-white border border-gray-200 rounded p-6 mb-6">
                <h2 className="font-bold mb-4">PayPal Button</h2>
                <div className="max-w-md">
                    <PayPalScriptProvider
                        options={{
                            clientId:
                                testMerchantAccount.credentials.pp_client_id,
                            currency: "USD",
                            vault: true,
                            components: "buttons",
                            intent: "subscription",
                        }}
                    >
                        <PayPalButton
                            planId={testPlanId}
                            merchantAccountId={testMerchantAccountId}
                            activeTenant={activeTenant}
                            onSuccess={handleSuccess}
                            onError={handleError}
                            onCancel={handleCancel}
                            mode={"subscription"}
                            className="mb-4"
                        />
                    </PayPalScriptProvider>
                </div>
            </div>

            {result && (
                <div className="bg-white border border-gray-200 rounded p-6">
                    <h2 className="font-bold mb-2">Payment Result</h2>
                    <pre className="bg-gray-50 p-4 rounded text-sm overflow-auto">
                        {JSON.stringify(result, null, 2)}
                    </pre>
                </div>
            )}

            <div className="mt-8 bg-gray-50 border border-gray-200 rounded p-4">
                <h3 className="font-bold mb-2 text-sm">Testing Instructions</h3>
                <ol className="text-sm space-y-1 list-decimal list-inside">
                    <li>Click the PayPal button above</li>
                    <li>Login with PayPal sandbox account</li>
                    <li>Approve the payment</li>
                    <li>Check the result below</li>
                    <li>
                        Verify in database: Invoice created, CheckoutSession
                        created
                    </li>
                </ol>
            </div>
        </div>
    );
}
