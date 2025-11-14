"use client";

import { Modal, ModalBody, ModalHeader } from "flowbite-react";
import { ReactNode } from "react";

type GenericModalProps = {
    isOpen: boolean;
    onClose: () => void;
    title?: string;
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
};

//prettier-ignore
const theme = {
  "root": {
    "base": "fixed inset-x-0 top-0 z-90 h-screen overflow-y-auto overflow-x-hidden md:inset-0 md:h-full bg-primary",
    "show": {
      "on": "flex bg-primary",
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
      "7xl": "max-w-7xl",
      "full": "w-full h-full max-w-full max-h-full m-0"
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
    "inner": "relative flex max-h-[90dvh] flex-col rounded-lg bg-white shadow "
  },
  "body": {
    "base": "flex-1 overflow-auto p-6 bg-primary rounded-b-lg",
    "popup": "pt-0 bg-primary"
  },
  "header": {
    "base": "flex items-start justify-between rounded-t border-b p-5 dark:border-gray-600 bg-primary",
    "popup": "border-b-0 p-2 ",
    "title": "text-xl font-medium text-gray-900 dark:text-secondary",
    "close": {
      "base": "cursor-pointer ml-auto inline-flex items-center rounded-lg bg-transparent p-1.5 text-sm text-gray-400 hover:bg-gray-200 hover:text-gray-900 dark:hover:bg-gray-600 dark:hover:text-secondary",
      "icon": "h-5 w-5"
    }
  },
  "footer": {
    "base": "flex items-center space-x-2 rounded-b border-gray-200 p-6 dark:border-gray-600",
    "popup": "border-t"
  }
}

function GenericModal({
    isOpen,
    onClose,
    title,
    children,
    size = "md",
    dismissible = true,
}: GenericModalProps) {
    return (
        <Modal
            theme={theme}
            show={isOpen}
            onClose={onClose}
            size={size}
            className="z-30"
            dismissible={dismissible}
        >
            {title && <ModalHeader>{title}</ModalHeader>}
            <ModalBody>{children}</ModalBody>
        </Modal>
    );
}

export { GenericModal };
