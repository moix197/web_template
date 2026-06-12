"use client";

import { shouldDisableAction } from "@moix197/helpers";
import { cn } from "../../lib/utils";
import { SolidButton } from "../buttons/GeneralButtons";
import { shouldShowAction } from "../../helpers/shouldShowAction";
import { useCustomActionHandler } from "../../helpers/useCustomActionHandler";

interface CustomActionButtonsProps {
    item: any;
    actions: any[];
    activeTenantId: string;
    category: string;
    relatedDataByCategory?: Record<string, any[]>;
    userTenant?: any;
    className?: string;
}

function CustomActionButtons({
    item,
    actions,
    activeTenantId,
    category,
    relatedDataByCategory = {},
    userTenant = {},
    className,
}: CustomActionButtonsProps) {
    const { handleAction, loadingItems } = useCustomActionHandler({
        activeTenantId,
        category,
    });

    const visibleActions = actions.filter((action) =>
        shouldShowAction(item, action)
    );

    return (
        <div className={cn("flex flex-wrap gap-2", className)}>
            {visibleActions.map((action, index) => {
                const isDisabled = shouldDisableAction(
                    action,
                    item,
                    relatedDataByCategory,
                    userTenant
                );

                const label =
                    action.label?.en ?? action.label?.es ?? action.label ?? "";

                const hasConfirmModal = !isDisabled && !!action.confirmModal?.active;

                return (
                    <SolidButton
                        key={index}
                        color={action.color}
                        isLoading={!!loadingItems[item._id]}
                        disabled={isDisabled}
                        checkConfirmation={hasConfirmModal ? true : undefined}
                        confirmationData={
                            hasConfirmModal
                                ? {
                                      titleText: action.confirmModal.titleText,
                                      bodyText: action.confirmModal.bodyText,
                                      confirmText: action.confirmModal.confirmText,
                                      closeText: action.confirmModal.closeText,
                                  }
                                : undefined
                        }
                        onClick={() => handleAction(item, action)}
                    >
                        {label}
                    </SolidButton>
                );
            })}
        </div>
    );
}

export { CustomActionButtons };
export type { CustomActionButtonsProps };
