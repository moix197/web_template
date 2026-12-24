"use client";
import { BasicForm } from "@moix197/forms";
import { useParams, useRouter } from "next/navigation";
import React, { useContext, useEffect, useRef } from "react";
import { postCall, SectionBorder } from "@moix197/base-ui";
import {
    notificationFromResponse,
    useNotificationActions,
} from "@moix197/notifications";
import { DashboardDataContext, toAutoSaveResult } from "@moix197/dashboard";
import { readProperty, readPropertyStrict } from "@moix197/helpers";
import { useTenantData } from "@moix197/workspaces";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";

function Dashboard() {
    const { category, tenantSlug } = useParams() as {
        category: string;
        tenantSlug: string;
    };
    const { locale } = useLocale();
    const router = useRouter();
    const { showNotification, dismissNotification } = useNotificationActions();
    const isOpen = useRef(true);
    const redirectNotices = useRef<number[]>([]);

    // Leaving the page cancels a pending redirect: the notifications outlive this page
    useEffect(() => {
        isOpen.current = true;
        const notices = redirectNotices.current;
        return () => {
            isOpen.current = false;
            notices.splice(0).forEach(dismissNotification);
        };
    }, [dismissNotification]);
    const { config, clearCategoryCache } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();

    async function createNew(formItem: object) {
        const postItem = {
            category,
            activeTenant: activeTenant || null,
            data: formItem,
        };
        const result = await postCall("/api/create", postItem);

        // Check if creation was successful
        const failed = readPropertyStrict(result, "err");
        const created = readProperty(result, "value");
        const createdId = readProperty(created, "_id");
        // Lists read before do not have the item, and its page would take it for removed
        if (!failed) clearCategoryCache(category);
        if (!failed && createdId && !isOpen.current) {
            // Left while saving: report the item, but don't pull the user away
            showNotification(notificationFromResponse(result));
        } else if (!failed && createdId) {
            // By _id, not seqId: not every category's rows carry the seqId, and the item
            // page would not find the item. It moves on to the seqId URL when they do.
            const redirectUrl = `/dashboard/${tenantSlug}/${category}/${createdId}`;

            // Get post-creation behavior from config
            const postCreationBehavior = config[category]?.postCreationBehavior;

            // Default behavior: immediate redirect without toast
            if (!postCreationBehavior) {
                router.push(redirectUrl);
                return toAutoSaveResult(result);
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
                    const noticeId = showNotification({
                        err: false,
                        message:
                            notificationFromResponse(result).message ||
                            "Item created successfully",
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
                    });
                    redirectNotices.current.push(noticeId);
                } else {
                    // Immediate redirect without toast
                    router.push(redirectUrl);
                }
            } else if (action === "stay") {
                // Stay on page, show notification
                if (showToast) {
                    showNotification(notificationFromResponse(result));
                }
                // Form clearing is handled by BasicForm's resetFormOnSubmit prop
            }
        } else {
            // Show error notification
            showNotification(notificationFromResponse(result));
        }

        return toAutoSaveResult(result);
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
                        cb={async (item) => {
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
