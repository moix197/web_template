"use client";
import { postCall } from "@moix197/base-ui";
import { uiStrings, useLocale } from "@moix197/i18n";
import { ConfirmationModal } from "@moix197/base-ui/src/components/modals/ConfirmationModal";
import {
    notificationFromResponse,
    useNotificationActions,
} from "@moix197/notifications";
import { readProperty } from "@moix197/helpers";
import { authSignOut } from "@moix197/auth";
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
        showNotification(notificationFromResponse(result));
        const invited = readProperty(result, "value");
        const tenantSlug = readProperty(invited, "tenantSlug");
        if (!readProperty(result, "err") && tenantSlug) {
            // 1. Join the new tenant room for real-time updates
            getClientSocket()?.emit("join-tenant", { tenantId: readProperty(invited, "tenantId") });

            // 2. Force page reload to get fresh data
            const tenantUrl = new URL(
                `/dashboard/${tenantSlug}`,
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
                otherAction={{ text: uiStrings.auth.logOut[locale], onClick: authSignOut }}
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
