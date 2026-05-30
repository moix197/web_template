"use client";
import { BasicForm } from "@moix197/forms";
import { useParams, useRouter } from "next/navigation";
import React, { useContext } from "react";
import { postCall, SectionBorder } from "@moix197/base-ui";
import { useNotificationActions } from "@moix197/notifications";
import { DashboardDataContext } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";

function Dashboard() {
    const { category, tenantSlug } = useParams() as {
        category: string;
        tenantSlug: string;
    };
    const { locale } = useLocale();
    const router = useRouter();
    const { showNotification } = useNotificationActions();
    const { config, attachItemToFrontData } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();

    async function createNew(formItem: object) {
        const postItem = {
            category,
            activeTenant: activeTenant || null,
            data: formItem,
        };
        const result = await postCall("/api/create", postItem);

        // Check if creation was successful
        if (!result.err && result.value?._id) {
            const itemId = result?.value?.seqId || result?.value?._id;
            const redirectUrl = `/dashboard/${tenantSlug}/${category}/${itemId}`;

            // Get post-creation behavior from config
            const postCreationBehavior = config[category]?.postCreationBehavior;

            // Default behavior: immediate redirect without toast
            if (!postCreationBehavior) {
                router.push(redirectUrl);
                return result;
            }

            // Config-driven behavior
            const action = postCreationBehavior.action || "redirect";
            const delay =
                postCreationBehavior.delay !== undefined
                    ? postCreationBehavior.delay
                    : 3000;
            const showToast =
                postCreationBehavior.showToast !== undefined
                    ? postCreationBehavior.showToast
                    : action === "redirect";

            if (action === "redirect") {
                // Show toast with countdown and redirect
                if (showToast && delay > 0) {
                    showNotification({
                        err: false,
                        message: result.message || "Item created successfully",
                        countdown: Math.ceil(delay / 1000),
                        onCountdownComplete: () => {
                            router.push(redirectUrl);
                        },
                        actions: [
                            {
                                label: "View Now",
                                onClick: () => router.push(redirectUrl),
                                primary: true,
                            },
                            {
                                label: "Stay Here",
                                onClick: () => {}, // Just dismisses the notification
                            },
                        ],
                    } as any);
                } else {
                    // Immediate redirect without toast
                    router.push(redirectUrl);
                }
            } else if (action === "stay") {
                // Stay on page, show notification
                if (showToast) {
                    showNotification(result);
                }
                // Form clearing is handled by BasicForm's resetFormOnSubmit prop
            }
        } else {
            // Show error notification
            showNotification(result);
        }

        return result;
    }

    // Determine if form should reset based on config
    const shouldResetForm =
        config[category]?.postCreationBehavior?.action === "stay" &&
        config[category]?.postCreationBehavior?.clearForm === true;

    return (
        <div>
            {config[category]?.forms && (
                <SectionBorder>
                    <BasicForm
                        operationType="create"
                        formValues={config[category]?.forms["new"]}
                        title={interpolate(uiStrings.common.newPrefix[locale], { singularName: config[category]?.data?.singularName ?? "" })}
                        btnText={"Create"}
                        cb={async (item: any) => {
                            return await createNew(item);
                        }}
                        resetFormOnSubmit={shouldResetForm}
                        config={config}
                        activeTenant={activeTenant}
                    ></BasicForm>
                </SectionBorder>
            )}
        </div>
    );
}

export default Dashboard;
