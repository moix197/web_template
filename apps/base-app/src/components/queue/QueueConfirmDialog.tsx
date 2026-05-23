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
    title = "Confirm action",
    message,
    confirmLabel = "Confirm",
    cancelLabel = "Cancel",
    onConfirm,
    onCancel,
}: QueueConfirmDialogProps) {
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) onCancel();
            }}
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>{message}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <SolidButton
                        onClick={onCancel}
                        className="!bg-gray-200 !text-gray-800 hover:!bg-gray-300"
                    >
                        {cancelLabel}
                    </SolidButton>
                    <SolidButton
                        onClick={onConfirm}
                        className="!bg-red-600 hover:!bg-red-700"
                    >
                        {confirmLabel}
                    </SolidButton>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export { QueueConfirmDialog };
