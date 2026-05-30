"use client";

import { HiMoon } from "@react-icons/all-files/hi/HiMoon";
import { HiSun } from "@react-icons/all-files/hi/HiSun";
import { useTheme } from "../../providers/ThemeProvider";
import { SolidButton } from "./GeneralButtons";
import { uiStrings, useLocale } from "@moix197/i18n";

export function ThemeToggle() {
    const { theme, toggleTheme } = useTheme();
    const { locale } = useLocale();
    const label =
        theme === "light"
            ? uiStrings.common.switchToDarkMode[locale]
            : uiStrings.common.switchToLightMode[locale];

    return (
        <SolidButton
            popoverText={label}
            popoverPosition={"bottom"}
            color="gray"
            size="sm"
            onClick={toggleTheme}
            className="!p-2 text-center"
            aria-label={label}
        >
            {theme === "light" ? (
                <HiMoon className="h-5 w-5 transition-transform hover:rotate-12" />
            ) : (
                <HiSun className="h-5 w-5 transition-transform hover:rotate-180" />
            )}
        </SolidButton>
    );
}
