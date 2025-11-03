"use client";

import { Button, Modal, ModalBody, Spinner } from "flowbite-react";
import { HiOutlineExclamationCircle } from "@react-icons/all-files/hi/HiOutlineExclamationCircle";
import { SolidButton } from "../buttons/GeneralButtons";
import { MouseEvent } from "react";

type ConfirmationModalProps = {
    isOpen: boolean;
    onConfirm?: (
        e: MouseEvent<HTMLButtonElement | HTMLAnchorElement>
    ) => void | Promise<void>;
    onClose?: (e?: any) => void;
    closeText?: string;
    confirmText?: string;
    confirmClass?: string;
    titleText?: string;
    actionColor?: string;
    bodyText?: string;
    href?: string; // if your SolidButton supports links
    isLoading?: boolean;
};

//prettier-ignore
const theme = {
  "root": {
    "base": "fixed inset-x-0 top-0 z-50 h-screen overflow-y-auto overflow-x-hidden  md:inset-0 md:h-full",
    "show": {
      "on": "flex bg-primary/50 dark:bg-primary/80 shadow-black-sm",
      "off": "hidden"
    },
    "sizes": {
      "sm": "max-w-sm",
      "md": "max-w-md",
      "lg": "max-w-lg",
      "xl": "max-w-xl",
      "2xl": "max-w-2xl",
      "3xl": "max-w-3xl",
      "4xl": "max-w-4xl",
      "5xl": "max-w-5xl",
      "6xl": "max-w-6xl",
      "7xl": "max-w-7xl"
    },
    "positions": {
      "top-left": "items-start justify-start",
      "top-center": "items-start justify-center",
      "top-right": "items-start justify-end",
      "center-left": "items-center justify-start",
      "center": "items-center justify-center",
      "center-right": "items-center justify-end",
      "bottom-right": "items-end justify-end",
      "bottom-center": "items-end justify-center",
      "bottom-left": "items-end justify-start"
    }
  },
  "content": {
    "base": "relative h-full w-full p-4 md:h-auto animate-bounce_in",
    "inner": "relative flex max-h-[90dvh] flex-col rounded-lg bg-white  dark:bg-gray-700"
  },
  "body": {
    "base": "flex-1 overflow-auto p-6",
    "popup": "pt-0"
  },
  "header": {
    "base": "flex items-start justify-between rounded-t border-b p-5 dark:border-gray-600",
    "popup": "border-b-0 p-2",
    "title": "text-xl font-medium text-gray-900 dark:text-secondary",
    "close": {
      "base": "ml-auto inline-flex items-center rounded-lg bg-transparent p-1.5 text-sm text-gray-400 hover:bg-gray-200 hover:text-gray-900 dark:hover:bg-gray-600 dark:hover:text-secondary",
      "icon": "h-5 w-5"
    }
  },
  "footer": {
    "base": "flex items-center space-x-2 rounded-b border-gray-200 p-6 dark:border-gray-600",
    "popup": "border-t"
  }
}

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
}: ConfirmationModalProps) {
    return (
        <Modal
            theme={theme}
            show={isOpen}
            onClose={onClose}
            size="md"
            popup
            className="z-40"
        >
            <ModalBody className="pt-4">
                {isLoading ? (
                    <div className="w-full flex justify-center items-center py-6">
                        <Spinner size="xl" aria-label="Loading" />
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
                                    className={`${confirmClass} ${actionColor}`}
                                    onClick={
                                        onConfirm
                                            ? async (e) => {
                                                  // If it's a link AND you also want to run confirm logic first,
                                                  // prevent navigation, run the action, then close (and optionally navigate).
                                                  if (href) e.preventDefault();

                                                  await onConfirm(e);
                                                  onClose?.(e);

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
                                    color="alternative"
                                    onClick={onClose}
                                >
                                    {closeText}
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
