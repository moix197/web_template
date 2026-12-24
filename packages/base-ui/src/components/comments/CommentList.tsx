"use client";

import { useContext } from "react";
import { CommentCard } from "./CommentCard";
import { InlineCommentForm } from "./InlineCommentForm";
import { SectionBorder } from "../borders/SectionBorder";
import { useTenantData } from "@moix197/workspaces";
import { DashboardDataContext } from "@moix197/dashboard";
import { uiStrings, useLocale } from "@moix197/i18n";
import type { RelatedSectionDef } from "@moix197/helpers";
import type { CommentRecord } from "../../types/comments";
import { toDateValue } from "../../utils/pathValue";

interface CommentListProps {
    relatedItemData?: CommentRecord[];
    relatedItem?: RelatedSectionDef;
    parentId?: string;
    parentCategory?: string;
}

export function CommentList({
    relatedItemData,
    relatedItem,
    parentId: directParentId,
    parentCategory,
}: CommentListProps) {
    const { activeTenant } = useTenantData();
    const { config, activeUserTenant } = useContext(DashboardDataContext);
    const { locale } = useLocale();

    // Get parent ID from relatedItemData or use direct prop
    const parentId = directParentId || relatedItemData?.[0]?._id;

    // Get component props from config
    const componentProps = relatedItem?.componentProps || {};
    const parentScope = componentProps.parentScope || parentCategory;

    // Use comments from relatedItemData prop (already filtered by scopeId)
    const comments = relatedItemData || [];

    // Get current user tenant from context
    const currentUserTenant = activeUserTenant;

    const commentsConfig = config?.comments;

    if (!commentsConfig) {
        return <div className="text-red-500">Comments config not found</div>;
    }

    if (!parentId) {
        return <div className="text-muted-foreground">{uiStrings.common.loading[locale]}</div>;
    }

    // Sort comments newest first
    const sortedComments = [...comments].sort(
        (a, b) =>
            toDateValue(b.createdAt).getTime() - toDateValue(a.createdAt).getTime(),
    );

    return (
        <SectionBorder
            title={uiStrings.comments.comments[locale]}
            collapsible={true}
            defaultExpanded={true}
            sectionId="comments"
            pageKey={parentScope}
            badge={{ count: sortedComments.length }}
        >
            <div className="space-y-4">
                {/* Inline Comment Form */}
                <InlineCommentForm
                    currentUserTenant={currentUserTenant}
                    parentId={parentId}
                    parentScope={parentScope}
                    config={commentsConfig}
                    activeTenant={activeTenant}
                    onSuccess={() => {}}
                />

                {/* Divider - only show if comments exist */}
                {sortedComments.length > 0 && (
                    <hr className="border-gray-hover dark:border-gray-600" />
                )}

                {/* Comments List */}
                {sortedComments.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">
                        {uiStrings.comments.noCommentsYet[locale]}
                    </div>
                ) : (
                    <div className="space-y-3">
                        {sortedComments.map((comment) => (
                            <CommentCard
                                key={comment._id}
                                comment={comment}
                                currentUserTenant={currentUserTenant}
                                config={commentsConfig}
                                activeTenant={activeTenant}
                                onReload={() => {}}
                            />
                        ))}
                    </div>
                )}
            </div>
        </SectionBorder>
    );
}
