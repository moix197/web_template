"use client";

import { Button, Tooltip } from "flowbite-react";
import { HiMoon } from "@react-icons/all-files/hi/HiMoon";
import { HiSun } from "@react-icons/all-files/hi/HiSun";
import { useTheme } from "../../providers/ThemeProvider";
import { SolidButton } from "./GeneralButtons";

export function ThemeToggle() {
    const { theme, toggleTheme } = useTheme();

    return (
        <SolidButton
            popoverText={
                theme === "light"
                    ? "Switch to dark mode"
                    : "Switch to light mode"
            }
            popoverPosition={"bottom"}
            color="gray"
            size="sm"
            onClick={toggleTheme}
            className="!p-2 text-center"
            aria-label={
                theme === "light"
                    ? "Switch to dark mode"
                    : "Switch to light mode"
            }
        >
            {theme === "light" ? (
                <HiMoon className="h-5 w-5 transition-transform hover:rotate-12" />
            ) : (
                <HiSun className="h-5 w-5 transition-transform hover:rotate-180" />
            )}
        </SolidButton>
    );
}
