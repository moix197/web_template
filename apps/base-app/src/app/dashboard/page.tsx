"use client";
import { ConfirmationModal } from "@moix197/base-ui/src/components/modals/ConfirmationModal";
import { useDashboardData } from "@moix197/base-dashboard";
import { useState } from "react";

function DashboardContent() {
    const [workspaceData, setWorkspaceData] = useState<any[] | null>(null);
    const [invitesData, setInvitesData] = useState<any[] | null>(null);

    useDashboardData("tenants", setWorkspaceData, false, null);
    useDashboardData("invites", setInvitesData, false, null);

    // Show modal only when user has no workspaces AND no invites
    const showCreateWorkspaceModal =
        workspaceData?.length === 0 && invitesData?.length === 0;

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

export default DashboardContent;
