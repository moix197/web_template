"use client";
import { ConfirmationModal } from "@moix197/base-ui/src/components/modals/ConfirmationModal";
import { useDashboardData } from "@moix197/base-dashboard";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, Suspense } from "react";
import { getLocalStorage } from "@moix197/helpers";

function DashboardContent() {
    const [workspaceData, setWorkspaceData] = useState<any[]>([]);
    const [invitesData, setInvitesData] = useState<any[]>([]);
    useDashboardData("tenants", setWorkspaceData, false, null);
    useDashboardData("invites", setInvitesData, false, null);
    const router = useRouter();
    const searchParams = useSearchParams();

    useEffect(() => {
        if (workspaceData?.length > 0) {
            // Check for last opened tenant in localStorage
            const lastTenantSlug = getLocalStorage<string>("lastTenantSlug");

            // Verify the last tenant still exists in user's workspaces
            const lastTenant = lastTenantSlug
                ? workspaceData.find((ws: any) => ws?.slug === lastTenantSlug)
                : null;

            // Redirect to last tenant if valid, otherwise first workspace
            const targetSlug = lastTenant?.slug || workspaceData[0]?.slug;
            router.push(`/dashboard/${targetSlug}`);
        } else if (invitesData?.length > 0) {
            // Check for pending invites before showing "create workspace" modal
            const pendingInvite = invitesData.find((invite: any) => invite.status === "pending");
            if (pendingInvite) {
                // Redirect to accept invite page with the first pending invite
                router.push(`/dashboard/acceptinvite?token=${searchParams.get("token") || ""}&tenantId=${pendingInvite.tenantId}`);
            }
        }
    }, [workspaceData, invitesData]);

    // Only show create workspace modal if no workspaces AND no pending invites
    const showCreateWorkspaceModal = workspaceData?.length === 0 && invitesData?.length === 0;

    return (
        <>
            {showCreateWorkspaceModal && (
                <ConfirmationModal
                    isOpen={true}
                    titleText="Welcome to your dashboard, we've noticed that you don't have any workspace, do you want to create one?"
                    confirmText="Yes, I want my own workspace"
                    href="/dashboard/workspaces/new"
                    isLoading={false}
                />
            )}
        </>
    );
}

function DashboardPage() {
    return (
        <Suspense fallback={<div>Loading...</div>}>
            <DashboardContent />
        </Suspense>
    );
}

export default DashboardPage;
