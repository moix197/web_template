// Server-side gate for the billing operator page: renders the page only for
// the system owner (same check as the /api/admin/billing routes, DB-verified
// per request) and a 404 for everyone else. The routes remain the real
// enforcement; this keeps the page unreachable and empty for other users.
import type { ReactNode } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { requireBillingOperator } from "@/lib/billingAdmin";

export default async function BillingAdminLayout({ children }: { children: ReactNode }) {
    const requestHeaders = await headers();
    try {
        await requireBillingOperator(new Request("http://localhost/dashboard/billing-admin", { headers: requestHeaders }));
    } catch {
        notFound();
    }
    return children;
}
