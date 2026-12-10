"use client";

import { useEffect } from "react";
import { DEFAULT_BRANDING, isSafeBrandColor, type ResolvedBranding } from "@/industries/_core/branding";

/**
 * Applies the active workspace's industry branding to the document: the tab
 * title and the brand colour, and restores both on unmount or when the branding
 * changes (workspace switch), with no reload.
 *
 * The colour overrides `--color-third-dark`, the variable `SolidButton`'s
 * default variant uses (`bg-third-dark/80`, see `app/globals.css`). The value
 * is re-checked with `isSafeBrandColor` before it touches the DOM.
 * Renders nothing; mount it next to `ThemeSyncer`.
 */
const BRAND_COLOR_VARIABLE = "--color-third-dark";

export function BrandingSyncer({ branding }: { branding: ResolvedBranding }) {
    const { appName, primaryColor } = branding;

    useEffect(() => {
        const previousTitle = document.title;
        document.title = appName || DEFAULT_BRANDING.appName;
        return () => {
            document.title = previousTitle;
        };
    }, [appName]);

    useEffect(() => {
        if (!isSafeBrandColor(primaryColor)) return;
        const root = document.documentElement;
        const previous = root.style.getPropertyValue(BRAND_COLOR_VARIABLE);
        root.style.setProperty(BRAND_COLOR_VARIABLE, primaryColor);
        return () => {
            if (previous) root.style.setProperty(BRAND_COLOR_VARIABLE, previous);
            else root.style.removeProperty(BRAND_COLOR_VARIABLE);
        };
    }, [primaryColor]);

    return null;
}
