"use client";
import { postCall } from "@moix197/base-ui";
import { uiStrings, useLocale } from "@moix197/i18n";
import { ConfirmationModal } from "@moix197/base-ui/src/components/modals/ConfirmationModal";
import { useNotificationActions } from "@moix197/notifications";
import { useSearchParams } from "next/navigation";
import { useState, Suspense } from "react";
import { getClientSocket } from "@/utils/getClientSocket";

function AcceptInviteContent() {
    const { locale } = useLocale();
    const [isLoading, setIsLoading] = useState(false);
    const searchParams = useSearchParams();
    const token = searchParams.get("token");
    const tenantId = searchParams.get("tenantId");
    const { showNotification } = useNotificationActions();

    //TODO ADD OPTION TO REJECT THE WORKSPACE INVITATION
    async function fireAcceptToken() {
        setIsLoading(true);
        const result = await postCall("/api/acceptinvite", { token, tenantId });
        showNotification(result);
        if (!result?.err && result?.value?.tenantSlug) {
            // 1. Join the new tenant room for real-time updates
            getClientSocket()?.emit("join-tenant", { tenantId: result.value.tenantId });

            // 2. Force page reload to get fresh data
            const tenantUrl = new URL(
                `/dashboard/${result?.value?.tenantSlug}`,
                window.location.origin,
            );
            window.location.assign(tenantUrl);
        } else {
            setIsLoading(false);
        }
    }

    return (
        <>
            <ConfirmationModal
                isOpen={true}
                titleText={uiStrings.nav.inviteModalTitle[locale]}
                confirmClass="animate-heartbeat_stop"
                confirmText={uiStrings.nav.acceptInviteConfirm[locale]}
                onConfirm={fireAcceptToken}
                isLoading={isLoading}
            ></ConfirmationModal>
        </>
    );
}

function AcceptInvitePage() {
    const { locale } = useLocale();
    return (
        <Suspense fallback={<div>{uiStrings.common.loading[locale]}</div>}>
            <AcceptInviteContent />
        </Suspense>
    );
}

export default AcceptInvitePage;
