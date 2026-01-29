"use client";

import { Modal, ModalBody, ModalHeader } from "./Modal";
import { ReactNode } from "react";
import { cn } from "../../lib/utils";

type GenericModalProps = {
    isOpen: boolean;
    onClose: () => void;
    title?: ReactNode;
    children: ReactNode;
    dismissible?: boolean;
    size?:
        | "sm"
        | "md"
        | "lg"
        | "xl"
        | "2xl"
        | "3xl"
        | "4xl"
        | "5xl"
        | "6xl"
        | "7xl"
        | "full";
    className?: string;
};

function GenericModal({
    isOpen,
    onClose,
    title,
    children,
    size = "md",
    dismissible = true,
    className,
}: GenericModalProps) {
    return (
        <Modal
            show={isOpen}
            onClose={onClose}
            size={size}
            className={cn("z-50", className)}
            dismissible={dismissible}
        >
            {title && <ModalHeader>{title}</ModalHeader>}
            <ModalBody>{children}</ModalBody>
        </Modal>
    );
}

export { GenericModal };
