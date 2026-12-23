"use client";

import { readCommentOptions } from "./readCommentOptions";
import { useState } from "react";
import dynamic from "next/dynamic";
import { Card } from "../ui/card";
import { Select } from "../forms/Select";
import { Badge } from "../badges/Badge";
import { Avatar } from "../avatars/Avatar";
import { SolidButton } from "../buttons/GeneralButtons";
import { FaEdit } from "@react-icons/all-files/fa/FaEdit";
import { FaTrash } from "@react-icons/all-files/fa/FaTrash";
import { postCall } from "@moix197/base-ui";
import {
    useNotificationActions,
    notificationFromResponse,
} from "@moix197/notifications";
import type { MentionData } from "@moix197/text-editor";
import { useDashboardData } from "@moix197/dashboard";
import { uiStrings, useLocale } from "@moix197/i18n";
import { sanitizeRichTextHtml } from "@moix197/helpers/src/sanitizeHtml";
import { toDateValue } from "../../utils/pathValue";
import type { DataRecord } from "@moix197/helpers";
import type {
    CommentActiveTenant,
    CommentRecord,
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

interface CommentCardProps {
    comment: CommentRecord;
    currentUserTenant: CommentUserTenant | null | undefined;
    config: CommentsConfigView | null | undefined;
    activeTenant: CommentActiveTenant | null | undefined;
    onReload: () => void;
}

export function CommentCard({
    comment,
    currentUserTenant,
    config,
    activeTenant,
    onReload,
}: CommentCardProps) {
    const [isEditing, setIsEditing] = useState(false);
    const [editBody, setEditBody] = useState(comment?.body || "");
    const [editMentions, setEditMentions] = useState<MentionData[]>(
        comment?.mentions || [],
    );
    const [editVisibility, setEditVisibility] = useState(
        comment?.visibility || "team",
    );
    const [isSaving, setIsSaving] = useState(false);
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();

    // Fetch users for mention autocomplete
    const [usersForMentions, setUsersForMentions] = useState<DataRecord[]>([]);
    useDashboardData("userTenants", setUsersForMentions, false);

    // Check if current user is the comment owner (with explicit null checks)
    const isOwner = Boolean(
        currentUserTenant?._id &&
        comment?.createdBy &&
        currentUserTenant._id.toString() === comment.createdBy.toString(),
    );

    const visibilityOptions = readCommentOptions(
        config?.forms?.update?.values?.find(
            (field) => field.name === "visibility",
        ),
    );

    // Format timestamp as relative time
    const getRelativeTime = (date: string | Date | undefined) => {
        const now = new Date();
        const commentDate = toDateValue(date);
        const diffMs = now.getTime() - commentDate.getTime();
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMins / 60);
        const diffDays = Math.floor(diffHours / 24);

        if (diffMins < 1) return uiStrings.comments.justNow[locale];
        if (diffMins < 60) return `${diffMins}m ago`;
        if (diffHours < 24) return `${diffHours}h ago`;
        if (diffDays < 7) return `${diffDays}d ago`;
        return commentDate.toLocaleDateString();
    };

    const handleEditorChange = (
        html: string,
        extractedMentions: MentionData[],
    ) => {
        setEditBody(html);
        setEditMentions(extractedMentions);
    };

    const handleSaveEdit = async () => {
        // Strip HTML tags for validation
        const textContent = editBody.replace(/<[^>]*>/g, "").trim();

        if (!textContent) {
            showNotification({
                err: true,
                message: uiStrings.comments.commentCannotBeEmpty[locale],
            });
            return;
        }

        setIsSaving(true);

        const result = await postCall("/api/update", {
            category: "comments",
            data: {
                body: editBody,
                mentions: editMentions,
                visibility: editVisibility,
            },
            id: comment._id,
            activeTenant,
        });

        setIsSaving(false);

        const notice = notificationFromResponse(result);

        if (!notice.err) {
            setIsEditing(false);
            onReload();
        }

        showNotification(notice);
    };

    const handleCancelEdit = () => {
        setEditBody(comment?.body || "");
        setEditMentions(comment?.mentions || []);
        setEditVisibility(comment?.visibility || "team");
        setIsEditing(false);
    };

    const handleDelete = async () => {
        const result = await postCall("/api/delete", {
            category: "comments",
            id: comment._id,
            activeTenant,
        });

        const notice = notificationFromResponse(result);
        showNotification(notice);

        if (!notice.err) {
            onReload();
        }
    };

    const getVisibilityColor = (visibility: string | undefined) => {
        switch (visibility) {
            case "internal":
                return "failure";
            case "team":
                return "info";
            case "assignees":
                return "warning";
            case "client":
                return "success";
            default:
                return "gray";
        }
    };

    // Render comment body with mentions highlighted
    const renderCommentBody = () => {
        if (!comment?.body) return null;

        return (
            <div
                className="text-sm text-gray-700 dark:text-gray-300 prose prose-sm dark:prose-invert max-w-none comment-body"
                dangerouslySetInnerHTML={{ __html: sanitizeRichTextHtml(comment.body) }}
            />
        );
    };

    return (
        <>
            <Card className="mb-2 p-6 border-gray-hover">
                <div className="flex items-start gap-3">
                    {/* Avatar */}
                    <Avatar
                        className="border border-third"
                        name={comment?.createdByDisplay?.name}
                        img={comment?.createdByDisplay?.image}
                        alt={comment?.createdByDisplay?.name || uiStrings.common.user[locale]}
                    />

                    <div className="flex-1">
                        {/* Header */}
                        <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                                <span className="font-semibold text-sm">
                                    {comment?.createdByDisplay?.name ||
                                        uiStrings.common.unknownUser[locale]}
                                </span>
                                <span className="text-xs text-gray-400">
                                    {getRelativeTime(comment?.createdAt)}
                                </span>
                                <Badge
                                    color={getVisibilityColor(
                                        comment?.visibility,
                                    )}
                                    size="xs"
                                >
                                    {comment?.visibility}
                                </Badge>
                            </div>

                            {/* Actions (only for owner) */}
                            {isOwner && !isEditing && (
                                <div className="flex gap-2">
                                    <SolidButton
                                        onClick={() => setIsEditing(true)}
                                        className="px-2"
                                        color="light"
                                        size="xs"
                                    >
                                        <FaEdit size={14} />
                                    </SolidButton>
                                    <SolidButton
                                        onClick={handleDelete}
                                        checkConfirmation={true}
                                        confirmationData={{
                                            titleText: uiStrings.comments.deleteComment[locale],
                                            bodyText:
                                                uiStrings.confirmDialog.deleteComment[locale],
                                            confirmText: uiStrings.common.delete[locale],
                                            actionColor: "!bg-red-600",
                                        }}
                                        className="px-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                                        color="light"
                                        size="xs"
                                    >
                                        <FaTrash size={14} />
                                    </SolidButton>
                                </div>
                            )}
                        </div>

                        {/* Body - View or Edit Mode */}
                        {isEditing ? (
                            <div className="space-y-3">
                                {/* Mention Textarea */}
                                <MentionTextarea
                                    value={editBody}
                                    onChange={handleEditorChange}
                                    placeholder={uiStrings.comments.writeAComment[locale]}
                                    usersForMentions={usersForMentions || []}
                                    activeTenantId={activeTenant?._id}
                                    rows={3}
                                />

                                {/* Controls row */}
                                <div className="flex items-center justify-between gap-3">
                                    {/* Visibility dropdown - max-width 200px */}
                                    <Select
                                        value={editVisibility}
                                        onChange={(e) =>
                                            setEditVisibility(e.target.value)
                                        }
                                        options={visibilityOptions.map(
                                            (opt) => ({
                                                value: opt.value,
                                                label: opt.name,
                                            }),
                                        )}
                                        className="text-sm"
                                    />

                                    {/* Action buttons */}
                                    <div className="flex gap-2">
                                        <SolidButton
                                            onClick={handleCancelEdit}
                                            color="gray"
                                            size="sm"
                                            disabled={isSaving}
                                        >
                                            {uiStrings.common.cancel[locale]}
                                        </SolidButton>
                                        <SolidButton
                                            onClick={handleSaveEdit}
                                            color="blue"
                                            size="sm"
                                            isLoading={isSaving}
                                            disabled={isSaving}
                                        >
                                            {uiStrings.common.save[locale]}
                                        </SolidButton>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            renderCommentBody()
                        )}
                    </div>
                </div>
            </Card>
        </>
    );
}
