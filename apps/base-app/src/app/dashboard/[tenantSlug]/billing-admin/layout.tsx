// Server-side gate for the billing operator page: renders the page only for
// the system owner (same check as the /api/admin/billing routes, DB-verified
// per request) and a 404 for everyone else. The routes remain the real
// enforcement; this keeps the page unreachable and empty for other users.
import type { ReactNode } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setupAuth } from "@/config/setupAuth";
import { requireBillingOperator } from "@/lib/billingAdmin";

export default async function BillingAdminLayout({ children }: { children: ReactNode }) {
    const requestHeaders = await headers();
    // Only API routes set the auth config up; a page has its own copy of the module.
    setupAuth();
    try {
        await requireBillingOperator(new Request("http://localhost/dashboard/billing-admin", { headers: requestHeaders }));
    } catch {
        notFound();
    }
    return children;
}
