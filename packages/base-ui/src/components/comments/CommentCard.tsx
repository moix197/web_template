"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Card, Avatar, Badge, Select } from "flowbite-react";
import { SolidButton } from "../buttons/GeneralButtons";
import { FaEdit } from "@react-icons/all-files/fa/FaEdit";
import { FaTrash } from "@react-icons/all-files/fa/FaTrash";
import { postCall } from "@moix197/base-ui";
import { useNotificationActions } from "@moix197/notifications";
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

interface CommentCardProps {
    comment: any;
    currentUserTenant: any;
    config: any;
    activeTenant: any;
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
        comment?.mentions || []
    );
    const [editVisibility, setEditVisibility] = useState(
        comment?.visibility || "team"
    );
    const [isSaving, setIsSaving] = useState(false);
    const { showNotification } = useNotificationActions();

    // Fetch users for mention autocomplete
    const [usersForMentions, setUsersForMentions] = useState<any[]>([]);
    useDashboardData("userTenants", setUsersForMentions, false);

    // Check if current user is the comment owner (with explicit null checks)
    const isOwner = Boolean(
        currentUserTenant?._id &&
            comment?.createdBy &&
            currentUserTenant._id.toString() === comment.createdBy.toString()
    );

    const visibilityOptions =
        config?.forms?.update?.values?.find(
            (field: any) => field.name === "visibility"
        )?.options || [];

    // Format timestamp as relative time
    const getRelativeTime = (date: string | Date) => {
        const now = new Date();
        const commentDate = new Date(date);
        const diffMs = now.getTime() - commentDate.getTime();
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMins / 60);
        const diffDays = Math.floor(diffHours / 24);

        if (diffMins < 1) return "Just now";
        if (diffMins < 60) return `${diffMins}m ago`;
        if (diffHours < 24) return `${diffHours}h ago`;
        if (diffDays < 7) return `${diffDays}d ago`;
        return commentDate.toLocaleDateString();
    };

    const handleEditorChange = (
        html: string,
        extractedMentions: MentionData[]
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
                message: "Comment cannot be empty",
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

        if (!result.err) {
            setIsEditing(false);
            onReload();
        }

        showNotification(result);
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

        showNotification(result);

        if (!result.err) {
            onReload();
        }
    };

    const getVisibilityColor = (visibility: string) => {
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
                dangerouslySetInnerHTML={{ __html: comment.body }}
            />
        );
    };

    return (
        <>
            <Card className="mb-3">
                <div className="flex items-start gap-3">
                    {/* Avatar */}
                    <Avatar
                        placeholderInitials={
                            comment?.createdByDisplay?.name
                                ?.split(" ")
                                .map((n: string) => n[0])
                                .join("")
                                .toUpperCase()
                                .slice(0, 2) || "?"
                        }
                        rounded
                        size="sm"
                    />

                    <div className="flex-1">
                        {/* Header */}
                        <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-2">
                                <span className="font-semibold text-sm">
                                    {comment?.createdByDisplay?.name ||
                                        "Unknown User"}
                                </span>
                                <span className="text-xs text-gray-500">
                                    {getRelativeTime(comment?.createdAt)}
                                </span>
                                <Badge
                                    color={getVisibilityColor(
                                        comment?.visibility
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
                                        className="p-1 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20"
                                        color="light"
                                        size="xs"
                                    >
                                        <FaEdit size={14} />
                                    </SolidButton>
                                    <SolidButton
                                        onClick={handleDelete}
                                        checkConfirmation={true}
                                        confirmationData={{
                                            titleText: "Delete Comment",
                                            bodyText: "Are you sure you want to delete this comment? This action cannot be undone.",
                                            confirmText: "Delete",
                                            actionColor: "!bg-red-600"
                                        }}
                                        className="p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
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
                                    placeholder="Write a comment... (@mention users)"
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
                                        className="text-sm"
                                        style={{ maxWidth: "200px" }}
                                        sizing="sm"
                                    >
                                        {visibilityOptions.map(
                                            (option: any) => (
                                                <option
                                                    key={option.value}
                                                    value={option.value}
                                                >
                                                    {option.name}
                                                </option>
                                            )
                                        )}
                                    </Select>

                                    {/* Action buttons */}
                                    <div className="flex gap-2">
                                        <SolidButton
                                            onClick={handleCancelEdit}
                                            color="gray"
                                            size="sm"
                                            disabled={isSaving}
                                        >
                                            Cancel
                                        </SolidButton>
                                        <SolidButton
                                            onClick={handleSaveEdit}
                                            color="blue"
                                            size="sm"
                                            isLoading={isSaving}
                                            disabled={isSaving}
                                        >
                                            Save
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
