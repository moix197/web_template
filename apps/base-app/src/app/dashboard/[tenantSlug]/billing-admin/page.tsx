"use client";

// Thin page for the billing operator dashboard. Access: the server layout next
// to this file only renders it for the system owner. The platform billing rows
// live in the system workspace (the active workspace feeds the data reads), so
// the page asks for it like the queue management page does.
import { useTenantData } from "@moix197/workspaces";
import { uiStrings, useLocale } from "@moix197/i18n";
import { BillingAdminDashboard } from "@/components/billing/BillingAdminDashboard";

export default function BillingAdminPage() {
    const { activeTenant } = useTenantData();
    const { locale } = useLocale();
    const systemSlug = process.env.NEXT_PUBLIC_SYSTEM_TENANT_SLUG;

    if (activeTenant?.slug && systemSlug && activeTenant.slug !== systemSlug) {
        return (
            <div className="flex min-h-[60vh] items-center justify-center p-8">
                <p className="max-w-sm text-center text-sm text-muted-foreground">
                    {uiStrings.billingAdmin.systemWorkspaceOnly[locale]}
                </p>
            </div>
        );
    }
    return <BillingAdminDashboard />;
}
