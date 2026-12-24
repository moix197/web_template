"use client";

import { readCommentOptions } from "./readCommentOptions";
import { useState } from "react";
import dynamic from "next/dynamic";
import { Select } from "../forms/Select";
import { Avatar } from "../avatars/Avatar";
import { SolidButton } from "../buttons/GeneralButtons";
import {
    useNotificationActions,
    notificationFromResponse,
} from "@moix197/notifications";
import { postCall } from "../../utils/helpers";
import type { MentionData } from "@moix197/text-editor";
import { useDashboardData } from "@moix197/dashboard";
import { uiStrings, useLocale } from "@moix197/i18n";
import type { DataRecord } from "@moix197/helpers";
import type {
    CommentActiveTenant,
    CommentsConfigView,
    CommentUserTenant,
} from "../../types/comments";

// Dynamic import to prevent SSR issues with Quill
const MentionTextarea = dynamic(
    () =>
        import("@moix197/text-editor").then((mod) => ({
            default: mod.MentionTextarea,
        })),
    {
        ssr: false,
        loading: () => (
            <div className="h-24 bg-gray-100 dark:bg-gray-700 rounded-lg animate-pulse" />
        ),
    },
);

interface InlineCommentFormProps {
    currentUserTenant: CommentUserTenant | null | undefined;
    parentId: string;
    parentScope: string | undefined;
    config: CommentsConfigView | null | undefined;
    activeTenant: CommentActiveTenant | null | undefined;
    onSuccess: () => void;
}

export function InlineCommentForm({
    currentUserTenant,
    parentId,
    parentScope,
    config,
    activeTenant,
    onSuccess,
}: InlineCommentFormProps) {
    const [isExpanded, setIsExpanded] = useState(false);
    const [body, setBody] = useState("");
    const [mentions, setMentions] = useState<MentionData[]>([]);
    const [visibility, setVisibility] = useState("team");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();

    // Fetch users for mention autocomplete
    const [usersForMentions, setUsersForMentions] = useState<DataRecord[]>([]);
    useDashboardData("userTenants", setUsersForMentions, false);

    const visibilityOptions = readCommentOptions(
        config?.forms?.new?.find((field) => field.name === "visibility"),
    );

    const handleEditorChange = (
        html: string,
        extractedMentions: MentionData[],
    ) => {
        setBody(html);
        setMentions(extractedMentions);
    };

    const handleSubmit = async () => {
        // Strip HTML tags for validation
        const textContent = body.replace(/<[^>]*>/g, "").trim();

        if (!textContent) {
            showNotification({
                err: true,
                message: uiStrings.comments.commentCannotBeEmpty[locale],
            });
            return;
        }

        setIsSubmitting(true);

        const result = await postCall("/api/create", {
            category: "comments",
            data: {
                scope: parentScope,
                scopeId: parentId,
                parentId: null,
                body: body,
                mentions: mentions,
                visibility,
            },
            activeTenant,
        });

        setIsSubmitting(false);

        const notice = notificationFromResponse(result);

        if (!notice.err) {
            // Success - reset form and collapse
            setBody("");
            setMentions([]);
            setVisibility("team");
            setIsExpanded(false);
            onSuccess();
        }

        showNotification(notice);
    };

    const handleCancel = () => {
        setBody("");
        setMentions([]);
        setVisibility("team");
        setIsExpanded(false);
    };

    // Collapsed state
    if (!isExpanded) {
        return (
            <div
                className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-gray-800 rounded-lg cursor-text hover:bg-gray-100 dark:hover:bg-gray-700/50 transition-colors min-h-[60px]"
                onClick={() => setIsExpanded(true)}
            >
                <Avatar
                    name={currentUserTenant?.display?.name}
                    img={currentUserTenant?.display?.image}
                    alt={currentUserTenant?.display?.name || uiStrings.common.user[locale]}
                />
                <span className="w-full p-3 text-sm bg-fourth border rounded-lg border-third-darker text-gray-500 dark:text-gray-400">
                    {uiStrings.comments.writeAComment[locale]}
                </span>
            </div>
        );
    }

    // Expanded state
    return (
        <div className="flex items-start gap-3 p-3 bg-gray-50 dark:bg-gray-800 rounded-lg">
            <Avatar
                name={currentUserTenant?.display?.name}
                img={currentUserTenant?.display?.image}
                alt={currentUserTenant?.display?.name || uiStrings.common.user[locale]}
            />

            <div className="flex-1 space-y-3">
                {/* Mention Textarea */}
                <MentionTextarea
                    value={body}
                    onChange={handleEditorChange}
                    placeholder={uiStrings.comments.writeAComment[locale]}
                    usersForMentions={usersForMentions || []}
                    activeTenantId={activeTenant?._id}
                    rows={3}
                />

                {/* Controls row */}
                <div className="flex items-center justify-between gap-3">
                    {/* Visibility dropdown */}
                    <Select
                        value={visibility}
                        onChange={(e) => setVisibility(e.target.value)}
                        options={visibilityOptions.map((opt) => ({
                            value: opt.value,
                            label: opt.name,
                        }))}
                        className="text-sm max-w-[200px]"
                    />

                    {/* Action buttons */}
                    <div className="flex gap-2">
                        <SolidButton
                            onClick={handleCancel}
                            className="bg-gray-500"
                            size="sm"
                            disabled={isSubmitting}
                        >
                            {uiStrings.common.cancel[locale]}
                        </SolidButton>
                        <SolidButton
                            onClick={handleSubmit}
                            size="sm"
                            isLoading={isSubmitting}
                            disabled={isSubmitting}
                        >
                            {uiStrings.comments.postComment[locale]}
                        </SolidButton>
                    </div>
                </div>
            </div>
        </div>
    );
}
