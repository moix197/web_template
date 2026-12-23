"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    ReactNode,
} from "react";

type Theme = "light" | "dark" | "system";

interface ThemeContextType {
    theme: Theme;
    toggleTheme: () => void;
    setThemeValue: (value: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

interface ThemeProviderProps {
    children: ReactNode;
    /**
     * Controlled theme value (from DB/external source).
     * When provided, this is the source of truth and localStorage is NOT read or
     * written — the caller is responsible for persistence via `onThemeChange`.
     * When absent, ThemeProvider falls back to its own localStorage-based
     * behaviour (backwards compatible).
     */
    theme?: Theme | null;
    /**
     * Callback fired when the user changes the theme.
     * Only called when `theme` prop is provided (controlled mode).
     */
    onThemeChange?: (value: Theme) => void;
}

/** Resolve a theme value to the actual class applied to <html>. */
function resolveEffectiveTheme(value: Theme): "light" | "dark" {
    if (value === "system") {
        if (typeof window !== "undefined") {
            return window.matchMedia("(prefers-color-scheme: dark)").matches
                ? "dark"
                : "light";
        }
        return "dark"; // SSR fallback
    }
    return value;
}

function applyThemeToDocument(value: Theme) {
    const effective = resolveEffectiveTheme(value);
    if (effective === "dark") {
        document.documentElement.classList.add("dark");
    } else {
        document.documentElement.classList.remove("dark");
    }
}

export function ThemeProvider({
    children,
    theme: controlledTheme,
    onThemeChange,
}: ThemeProviderProps) {
    const isControlled = controlledTheme !== undefined;

    // Internal state used only in uncontrolled (localStorage) mode.
    // Initialised to "dark" to match the <html className="dark"> default in
    // layout.tsx; the mount effect will correct it from localStorage.
    const [internalTheme, setInternalTheme] = useState<Theme>("dark");

    // Uncontrolled mode: sync from localStorage on mount.
    useEffect(() => {
        if (!isControlled) {
            // Unchecked: only this provider writes the "theme" key.
            const stored = localStorage.getItem("theme") as Theme | null;
            if (stored) {
                setInternalTheme(stored);
            }
        }
    // Only run on mount — isControlled is determined by the initial render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Controlled mode: apply the incoming theme value to the document whenever
    // it changes (including after the async load resolves).
    useEffect(() => {
        if (isControlled && controlledTheme) {
            applyThemeToDocument(controlledTheme);
        }
    }, [isControlled, controlledTheme]);

    // The active theme: controlled prop takes priority; fall back to internal.
    const activeTheme: Theme =
        isControlled && controlledTheme ? controlledTheme : internalTheme;

    const setThemeValue = useCallback(
        (value: Theme) => {
            if (isControlled) {
                applyThemeToDocument(value);
                onThemeChange?.(value);
            } else {
                setInternalTheme(value);
                localStorage.setItem("theme", value);
                applyThemeToDocument(value);
            }
        },
        [isControlled, onThemeChange],
    );

    const toggleTheme = useCallback(() => {
        const next: Theme = activeTheme === "dark" ? "light" : "dark";
        setThemeValue(next);
    }, [activeTheme, setThemeValue]);

    const ctxValue = useMemo(
        () => ({ theme: activeTheme, toggleTheme, setThemeValue }),
        [activeTheme, toggleTheme, setThemeValue],
    );

    return (
        <ThemeContext.Provider value={ctxValue}>
            {children}
        </ThemeContext.Provider>
    );
}

export function useTheme() {
    const context = useContext(ThemeContext);
    if (context === undefined) {
        throw new Error("useTheme must be used within a ThemeProvider");
    }
    return context;
}
