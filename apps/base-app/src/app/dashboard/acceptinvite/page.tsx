"use client";
import { postCall } from "@moix197/base-ui";
import { ConfirmationModal } from "@moix197/base-ui/src/components/modals/ConfirmationModal";
import { useNotifications } from "@moix197/notifications";
import { useSearchParams } from "next/navigation";
import { useContext, useState, Suspense } from "react";
import { useRouter } from "next/navigation";
import { DashboardDataContext } from "@moix197/base-dashboard";

function AcceptInviteContent() {
    const [isLoading, setIsLoading] = useState(false);
    const searchParams = useSearchParams();
    const token = searchParams.get("token");
    const tenantId = searchParams.get("tenantId");
    const { showNotification } = useNotifications();
    const router = useRouter();
    const ctx = useContext(DashboardDataContext);

    //TODO ADD OPTION TO REJECT THE WORKSPACE INVITATION
    async function fireAcceptToken() {
        setIsLoading(true);
        const result = await postCall("/api/acceptinvite", { token, tenantId });
        showNotification(result);
        if (!result?.err && result?.value?.tenantSlug) {
            await ctx.getAllItems("tenants");
            setIsLoading(false);
            router.push(`/dashboard/${result?.value?.tenantSlug}`);
        } else {
            setIsLoading(false);
        }
    }

    return (
        <>
            <ConfirmationModal
                isOpen={true}
                titleText="You have been invited to a new workspace, feel like joining?"
                confirmClass="animate-heartbeat_stop"
                confirmText="Yes, I want to join"
                onConfirm={fireAcceptToken}
                isLoading={isLoading}
            ></ConfirmationModal>
        </>
    );
}

function AcceptInvitePage() {
    return (
        <Suspense fallback={<div>Loading...</div>}>
            <AcceptInviteContent />
        </Suspense>
    );
}

export default AcceptInvitePage;
