"use client";
import { ConfirmationModal } from "@moix197/base-ui/src/components/modals/ConfirmationModal";
import { useDashboardData } from "@moix197/base-dashboard";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

function DashboardPage() {
    const [workspaceData, setWorkspaceData] = useState<any[]>([]);
    useDashboardData("tenants", setWorkspaceData, false, null);
    const router = useRouter();

    useEffect(() => {
        if (workspaceData?.length > 0)
            router.push(`/dashboard/${workspaceData[0]?.slug}`);
    }, [workspaceData]);

    return (
        <>
            <ConfirmationModal
                isOpen={true}
                titleText="Welcome to your dashboard, we've noticed that you don't have any workspace, do you want to create one?"
                confirmText="Yes, I want my own workspace"
                href="/dashboard/workspaces/new"
                isLoading={false}
            />
        </>
    );
}

export default DashboardPage;
