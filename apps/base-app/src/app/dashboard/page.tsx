"use client";
import { ConfirmationModal } from "@moix197/base-ui/src/components/modals/ConfirmationModal";
import { useDashboardData } from "@moix197/dashboard";
import type { DashboardItem } from "@moix197/dashboard";
import { useState } from "react";
import { useTenantData } from "@moix197/workspaces";
import { authSignOut } from "@moix197/auth";
import { uiStrings, useLocale } from "@moix197/i18n";

function DashboardContent() {
    const { locale } = useLocale();
    const [invitesData, setInvitesData] = useState<DashboardItem[] | null>(null);
    const { configState } = useTenantData();

    useDashboardData("invites", setInvitesData, false, null);

    // Show modal only for new users (no tenants, no invites)
    // DashboardContext handles tenant resolution and sets isNewUser flag
    const isNewUser = configState?.status === "success" && configState.isNewUser === true;
    const showCreateWorkspaceModal = isNewUser && invitesData?.length === 0;

    return (
        <>
            {showCreateWorkspaceModal && (
                <ConfirmationModal
                    isOpen={true}
                    titleText={uiStrings.nav.noWorkspaceWelcome[locale]}
                    confirmText={uiStrings.nav.createWorkspaceConfirm[locale]}
                    href="/dashboard/workspaces/new"
                    isLoading={false}
                    otherAction={{ text: uiStrings.auth.logOut[locale], onClick: authSignOut }}
                />
            )}
        </>
    );
}

export default DashboardContent;
