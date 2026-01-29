"use client";
import { ConfirmationModal } from "@moix197/base-ui/src/components/modals/ConfirmationModal";
import { useDashboardData } from "@moix197/dashboard";
import { useState } from "react";
import { useTenantData } from "@moix197/workspaces";

function DashboardContent() {
    const [invitesData, setInvitesData] = useState<any[] | null>(null);
    const { configState } = useTenantData();

    useDashboardData("invites", setInvitesData, false, null);

    // Show modal only for new users (no tenants, no invites)
    // DashboardContext handles tenant resolution and sets isNewUser flag
    const isNewUser = configState?.isNewUser === true;
    const showCreateWorkspaceModal = isNewUser && invitesData?.length === 0;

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
