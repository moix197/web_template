"use client";

import { useContext, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { DashboardDataContext } from "@moix197/dashboard";
import { BulkCreateForm } from "./BulkCreateForm";

export default function BulkCreatePage() {
    const { category, tenantSlug } = useParams() as {
        category: string;
        tenantSlug: string;
    };
    const { config, isLoading } = useContext(DashboardDataContext);
    const router = useRouter();
    const [guardPassed, setGuardPassed] = useState(false);

    const categoryConfig = config?.[category];
    const allowCreateInBulk = categoryConfig?.allowCreateInBulk === true;

    useEffect(() => {
        if (isLoading) return;
        if (config && !allowCreateInBulk) {
            router.replace(`/dashboard/${tenantSlug}/${category}`);
        }
    }, [isLoading, config, allowCreateInBulk, router, tenantSlug, category]);

    // Once the guard passes, keep showing the form even if config reloads
    const passesNow = !isLoading && !!config && allowCreateInBulk;
    if (passesNow && !guardPassed) setGuardPassed(true);

    if (guardPassed || passesNow) {
        return <BulkCreateForm />;
    }

    return null;
}
