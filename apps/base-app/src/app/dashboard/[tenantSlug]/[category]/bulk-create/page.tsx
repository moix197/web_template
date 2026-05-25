"use client";

import { useContext, useEffect, useRef } from "react";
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
    const guardPassed = useRef(false);

    const categoryConfig = config?.[category];
    const allowCreateInBulk = categoryConfig?.allowCreateInBulk === true;

    useEffect(() => {
        if (isLoading) return;
        if (config && !allowCreateInBulk) {
            router.replace(`/dashboard/${tenantSlug}/${category}`);
        }
    }, [isLoading, config, allowCreateInBulk, router, tenantSlug, category]);

    if (guardPassed.current) {
        return <BulkCreateForm />;
    }

    if (isLoading || !config) return null;
    if (!allowCreateInBulk) return null;

    guardPassed.current = true;
    return <BulkCreateForm />;
}
