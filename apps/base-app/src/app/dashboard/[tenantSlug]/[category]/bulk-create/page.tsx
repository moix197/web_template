"use client";

import React, { useContext, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { DashboardDataContext } from "@moix197/dashboard";
import { BulkCreateForm } from "./BulkCreateForm";

/**
 * Bulk-create page for a config category.
 *
 * Guards:
 * - Redirects to the category listing page if `config[category].allowCreateInBulk` is
 *   not true. This mirrors how the rest of the dashboard pages gate access via config flags.
 * - Waits until config is loaded before making the guard decision to avoid
 *   flash-redirecting during initial render.
 */
export default function BulkCreatePage() {
    const { category, tenantSlug } = useParams() as {
        category: string;
        tenantSlug: string;
    };
    const { config, isLoading } = useContext(DashboardDataContext);
    const router = useRouter();

    const categoryConfig = config?.[category];
    const allowCreateInBulk = categoryConfig?.allowCreateInBulk === true;

    useEffect(() => {
        // Wait until config has finished loading before evaluating the guard.
        if (isLoading) return;
        if (config && !allowCreateInBulk) {
            router.replace(`/dashboard/${tenantSlug}/${category}`);
        }
    }, [isLoading, config, allowCreateInBulk, router, tenantSlug, category]);

    // Still loading config — render nothing to avoid a flash
    if (isLoading || !config) return null;

    // Guard triggered — component will redirect via effect; return null in the meantime
    if (!allowCreateInBulk) return null;

    return <BulkCreateForm />;
}
