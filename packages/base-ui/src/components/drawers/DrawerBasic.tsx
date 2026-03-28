"use client";

import React from "react";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetHeader,
    SheetTitle,
} from "../ui/sheet";
import { useEffect, useState } from "react";

interface DrawerBasicProps {
    className?: string;
    openDrawer: boolean;
    setOpenDrawer: (open: boolean) => void;
    children: React.ReactNode;
    requireConfirmation?: boolean;
    title?: string;
    position?: "right" | "top" | "bottom" | "left";
}

function DrawerBasic({
    className,
    openDrawer,
    setOpenDrawer,
    children,
    requireConfirmation = false,
    title = "",
    position = "right",
}: DrawerBasicProps) {
    const [isOpen, setIsOpen] = useState(false);

    const handleClose = (open: boolean) => {
        if (!open) {
            if (
                requireConfirmation &&
                !confirm("Are you sure you want to close?")
            ) {
                return; // Prevent closing
            }
            setIsOpen(false);
            setOpenDrawer(false);
        } else {
            setIsOpen(true);
            setOpenDrawer(true);
        }
    };

    useEffect(() => {
        if (openDrawer !== isOpen) {
            setIsOpen(openDrawer);
        }
    }, [openDrawer]);

    return (
        <Sheet open={isOpen} onOpenChange={handleClose}>
            <SheetContent
                side={position}
                className={`bg-primary  overflow-y-auto ${className || ""}`}
            >
                {title ? (
                    <SheetHeader>
                        <SheetTitle className="uppercase mb-4">
                            {title}
                        </SheetTitle>
                    </SheetHeader>
                ) : (
                    <SheetHeader className="sr-only">
                        <SheetTitle>Panel</SheetTitle>
                    </SheetHeader>
                )}
                {children}
            </SheetContent>
        </Sheet>
    );
}

export { DrawerBasic };
