"use client";

import { Modal, ModalBody } from "./Modal";
import { Button } from "../buttons/Button";
import { Loader2 } from "lucide-react";
import { HiOutlineExclamationCircle } from "@react-icons/all-files/hi/HiOutlineExclamationCircle";
import { SolidButton } from "../buttons/GeneralButtons";
import { MouseEvent } from "react";

type ConfirmationModalProps = {
    isOpen: boolean;
    onConfirm?: (
        e: MouseEvent<HTMLButtonElement | HTMLAnchorElement>
    ) => void | Promise<void> | null;
    onClose?: () => void;
    closeText?: string | null;
    confirmText?: string | null;
    confirmClass?: string;
    titleText?: string | null;
    actionColor?: string | null;
    bodyText?: string | null;
    href?: string; // if your SolidButton supports links
    isLoading?: boolean;
    /** A second way on, such as signing out. Unlike `onClose`, only its button runs it, not Escape or a click outside. */
    otherAction?: { text: string; onClick: () => void | Promise<void> };
};

function ConfirmationModal({
    onConfirm,
    onClose,
    closeText = "No, cancel",
    confirmText = "Yes, I'm sure",
    confirmClass = "animate-heartbeat_stop",
    titleText = "Are you sure you want to delete this item?",
    actionColor,
    bodyText,
    isOpen,
    href,
    isLoading = false,
    otherAction,
}: ConfirmationModalProps) {
    return (
        <Modal show={isOpen} onClose={onClose} size="md" popup className="z-50">
            <ModalBody className="pt-4">
                {isLoading ? (
                    <div className="w-full flex justify-center items-center py-6">
                        <Loader2 className="h-12 w-12 animate-spin text-gray-400" />
                    </div>
                ) : (
                    <div className="text-center">
                        <HiOutlineExclamationCircle
                            className={`mx-auto mb-4 h-20 w-20 text-gray-400 dark:text-gray-200`}
                        />
                        <h3 className="mb-5 text-lg font-normal text-gray-500 dark:text-gray-400">
                            {titleText}
                        </h3>
                        {bodyText && (
                            <p className="mb-5 text-sm text-gray-400 dark:text-gray-300">
                                {bodyText}
                            </p>
                        )}

                        <div className="flex justify-center gap-4">
                            {(onConfirm || href) && (
                                <SolidButton
                                    href={href}
                                    isLoading={isLoading}
                                    className={`${confirmClass} ${actionColor ?? ""}`}
                                    onClick={
                                        onConfirm
                                            ? async (e) => {
                                                  // If it's a link AND you also want to run confirm logic first,
                                                  // prevent navigation, run the action, then close (and optionally navigate).
                                                  if (href) e.preventDefault();

                                                  await onConfirm(e);
                                                  onClose?.();

                                                  // Optional: if you prevented default above and SolidButton won't auto-navigate,
                                                  // manually navigate here (pick one that matches your app):
                                                  if (href) {
                                                      // window.location.href = href;
                                                      // or use next/navigation's router.push if this is a client component
                                                      // router.push(href);
                                                  }
                                              }
                                            : undefined
                                    }
                                >
                                    {confirmText}
                                </SolidButton>
                            )}
                            {onClose && (
                                <Button
                                    className="!cursor-pointer"
                                    variant="outline"
                                    onClick={onClose}
                                >
                                    {closeText}
                                </Button>
                            )}
                            {otherAction && (
                                <Button
                                    className="!cursor-pointer"
                                    variant="outline"
                                    onClick={() => void otherAction.onClick()}
                                >
                                    {otherAction.text}
                                </Button>
                            )}
                        </div>
                    </div>
                )}
            </ModalBody>
        </Modal>
    );
}

export { ConfirmationModal };
