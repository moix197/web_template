"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Avatar, Select } from "flowbite-react";
import { SolidButton } from "../buttons/GeneralButtons";
import { useNotificationActions } from "@moix197/notifications";
import { postCall } from "../../utils/helpers";
import type { MentionData } from "@moix197/text-editor";
import { useDashboardData } from "@moix197/dashboard";

// Dynamic import to prevent SSR issues with Quill
const MentionTextarea = dynamic(
    () => import("@moix197/text-editor").then((mod) => ({ default: mod.MentionTextarea })),
    {
        ssr: false,
        loading: () => (
            <div className="h-24 bg-gray-100 dark:bg-gray-700 rounded-lg animate-pulse" />
        ),
    }
);

interface InlineCommentFormProps {
    currentUserTenant: any;
    parentId: string;
    parentScope: string;
    config: any;
    activeTenant: any;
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

    // Fetch users for mention autocomplete
    const [usersForMentions, setUsersForMentions] = useState<any[]>([]);
    useDashboardData("userTenants", setUsersForMentions, false);

    const visibilityOptions =
        config?.forms?.new?.find((field: any) => field.name === "visibility")
            ?.options || [];

    const handleEditorChange = (
        html: string,
        extractedMentions: MentionData[]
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
                message: "Comment cannot be empty",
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

        if (!result.err) {
            // Success - reset form and collapse
            setBody("");
            setMentions([]);
            setVisibility("team");
            setIsExpanded(false);
            onSuccess();
        }

        showNotification(result);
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
                    placeholderInitials={
                        currentUserTenant?.display?.name
                            ?.split(" ")
                            .map((n: string) => n[0])
                            .join("")
                            .toUpperCase()
                            .slice(0, 2) || "?"
                    }
                    rounded
                    size="sm"
                />
                <span className="w-full p-3 text-sm bg-fourth border rounded-lg border-gray-600 text-gray-500 dark:text-gray-400">
                    Write a comment...
                </span>
            </div>
        );
    }

    // Expanded state
    return (
        <div className="flex items-start gap-3 p-3 bg-gray-50 dark:bg-gray-800 rounded-lg">
            <Avatar
                placeholderInitials={
                    currentUserTenant?.display?.name
                        ?.split(" ")
                        .map((n: string) => n[0])
                        .join("")
                        .toUpperCase()
                        .slice(0, 2) || "?"
                }
                rounded
                size="sm"
            />

            <div className="flex-1 space-y-3">
                {/* Mention Textarea */}
                <MentionTextarea
                    value={body}
                    onChange={handleEditorChange}
                    placeholder="Write a comment... (@mention users)"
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
                        className="text-sm max-w-[200px]"
                        sizing="sm"
                    >
                        {visibilityOptions.map((option: any) => (
                            <option key={option.value} value={option.value}>
                                {option.name}
                            </option>
                        ))}
                    </Select>

                    {/* Action buttons */}
                    <div className="flex gap-2">
                        <SolidButton
                            onClick={handleCancel}
                            color="gray"
                            size="sm"
                            disabled={isSubmitting}
                        >
                            Cancel
                        </SolidButton>
                        <SolidButton
                            onClick={handleSubmit}
                            color="blue"
                            size="sm"
                            isLoading={isSubmitting}
                            disabled={isSubmitting}
                        >
                            Post
                        </SolidButton>
                    </div>
                </div>
            </div>
        </div>
    );
}
