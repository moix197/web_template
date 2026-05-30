"use client";

// Generic confirmation dialog backed by the shadcn Dialog primitive already
// shipped in @moix197/base-ui (`src/components/ui/dialog.tsx`). No business
// logic — caller wires up `onConfirm` / `onCancel`. Buttons use SolidButton
// per the platform invariant.

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@moix197/base-ui/src/components/ui/dialog";
import { SolidButton } from "@moix197/base-ui";
import { uiStrings, useLocale } from "@moix197/i18n";

interface QueueConfirmDialogProps {
    open: boolean;
    title?: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    onConfirm: () => void;
    onCancel: () => void;
}

function QueueConfirmDialog({
    open,
    title,
    message,
    confirmLabel,
    cancelLabel,
    onConfirm,
    onCancel,
}: QueueConfirmDialogProps) {
    const { locale } = useLocale();
    const resolvedTitle = title ?? uiStrings.queue.confirmQueueAction[locale];
    const resolvedConfirmLabel = confirmLabel ?? uiStrings.confirmDialog.confirm[locale];
    const resolvedCancelLabel = cancelLabel ?? uiStrings.common.cancel[locale];

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onCancel();
            }}
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{resolvedTitle}</DialogTitle>
                    <DialogDescription>{message}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <SolidButton
                        onClick={onCancel}
                        className="!bg-gray-200 !text-gray-800 hover:!bg-gray-300"
                    >
                        {resolvedCancelLabel}
                    </SolidButton>
                    <SolidButton
                        onClick={onConfirm}
                        className="!bg-red-600 hover:!bg-red-700"
                    >
                        {resolvedConfirmLabel}
                    </SolidButton>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export { QueueConfirmDialog };
