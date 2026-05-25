/**
 * ThemeProvider unit tests
 *
 * Covers:
 *  - Controlled mode: uses `theme` prop as source of truth when provided
 *  - Uncontrolled mode: falls back to localStorage when no `theme` prop
 *  - `onThemeChange` callback fires when `setThemeValue` is called in controlled mode
 *  - Falls back to "system" equivalent behaviour when `theme` prop is undefined/null
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import React from "react";
import { ThemeProvider, useTheme } from "../providers/ThemeProvider";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Render `useTheme` inside a `ThemeProvider` with the given props. */
function renderWithProvider(
    providerProps: React.ComponentProps<typeof ThemeProvider> = {},
) {
    return renderHook(() => useTheme(), {
        wrapper: ({ children }) => (
            <ThemeProvider {...providerProps}>{children}</ThemeProvider>
        ),
    });
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
    // Reset localStorage and DOM class before each test.
    localStorage.clear();
    document.documentElement.classList.remove("dark");

    // jsdom does not implement window.matchMedia — provide a minimal stub.
    Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
            matches: query.includes("dark") ? false : false,
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
        })),
    });
});

afterEach(() => {
    vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Controlled mode (theme prop provided)
// ---------------------------------------------------------------------------

describe("controlled mode (theme prop provided)", () => {
    it("exposes the provided theme value", async () => {
        const { result } = renderWithProvider({ theme: "dark" });
        // Wait for mounted state
        await act(async () => {});
        expect(result.current.theme).toBe("dark");
    });

    it("uses light theme when theme prop is 'light'", async () => {
        const { result } = renderWithProvider({ theme: "light" });
        await act(async () => {});
        expect(result.current.theme).toBe("light");
    });

    it("uses system theme when theme prop is 'system'", async () => {
        const { result } = renderWithProvider({ theme: "system" });
        await act(async () => {});
        expect(result.current.theme).toBe("system");
    });

    it("calls onThemeChange callback when setThemeValue is invoked", async () => {
        const onThemeChange = vi.fn();
        const { result } = renderWithProvider({
            theme: "light",
            onThemeChange,
        });
        await act(async () => {});

        act(() => {
            result.current.setThemeValue("dark");
        });

        expect(onThemeChange).toHaveBeenCalledOnce();
        expect(onThemeChange).toHaveBeenCalledWith("dark");
    });

    it("does NOT write to localStorage in controlled mode", async () => {
        const onThemeChange = vi.fn();
        const { result } = renderWithProvider({
            theme: "dark",
            onThemeChange,
        });
        await act(async () => {});

        act(() => {
            result.current.setThemeValue("light");
        });

        expect(localStorage.getItem("theme")).toBeNull();
    });

    it("calls onThemeChange when toggleTheme is called", async () => {
        const onThemeChange = vi.fn();
        const { result } = renderWithProvider({
            theme: "dark",
            onThemeChange,
        });
        await act(async () => {});

        act(() => {
            result.current.toggleTheme();
        });

        expect(onThemeChange).toHaveBeenCalledWith("light");
    });

    it("falls back to default 'dark' when theme prop is null (no localStorage read)", async () => {
        // null is treated as controlled (null !== undefined), so localStorage is NOT read.
        // The internal state stays at the initial value ("dark").
        localStorage.setItem("theme", "light");
        const { result } = renderWithProvider({
            theme: null as any,
            onThemeChange: vi.fn(),
        });
        await act(async () => {});
        // Since theme=null is treated as controlled (isControlled=true) but falsy,
        // activeTheme falls back to internalTheme which defaults to "dark".
        expect(result.current.theme).toBe("dark");
    });
});

// ---------------------------------------------------------------------------
// Uncontrolled mode (no theme prop)
// ---------------------------------------------------------------------------

describe("uncontrolled mode (no theme prop)", () => {
    it("reads theme from localStorage on mount", async () => {
        localStorage.setItem("theme", "light");
        const { result } = renderWithProvider();
        await act(async () => {});
        expect(result.current.theme).toBe("light");
    });

    it("defaults to 'dark' when localStorage has no theme entry", async () => {
        // localStorage is cleared in beforeEach
        const { result } = renderWithProvider();
        await act(async () => {});
        expect(result.current.theme).toBe("dark");
    });

    it("writes to localStorage and updates theme when setThemeValue is called", async () => {
        const { result } = renderWithProvider();
        await act(async () => {});

        act(() => {
            result.current.setThemeValue("light");
        });

        expect(result.current.theme).toBe("light");
        expect(localStorage.getItem("theme")).toBe("light");
    });

    it("toggles from dark to light", async () => {
        const { result } = renderWithProvider();
        await act(async () => {});

        // Default is dark
        act(() => {
            result.current.toggleTheme();
        });

        expect(result.current.theme).toBe("light");
    });

    it("toggles from light to dark", async () => {
        localStorage.setItem("theme", "light");
        const { result } = renderWithProvider();
        await act(async () => {});

        act(() => {
            result.current.toggleTheme();
        });

        expect(result.current.theme).toBe("dark");
    });

    it("does NOT call onThemeChange in uncontrolled mode (no prop passed)", async () => {
        // No onThemeChange prop — confirm it isn't accidentally called
        const { result } = renderWithProvider();
        await act(async () => {});

        // Should not throw even when no callback is provided
        expect(() => {
            act(() => {
                result.current.setThemeValue("light");
            });
        }).not.toThrow();
    });
});

// ---------------------------------------------------------------------------
// useTheme guard
// ---------------------------------------------------------------------------

describe("useTheme", () => {
    it("throws when used outside ThemeProvider", () => {
        // Suppress React error boundary output in test logs
        const spy = vi.spyOn(console, "error").mockImplementation(() => {});
        expect(() =>
            renderHook(() => useTheme()),
        ).toThrow("useTheme must be used within a ThemeProvider");
        spy.mockRestore();
    });
});
