/**
 * SectionBorder unit tests
 *
 * Covers:
 *  - Controlled mode: uses `getPersistedState` callback when provided
 *  - Uncontrolled mode: falls back to localStorage when no callbacks
 *  - Calls `onPersistState` when the section is toggled
 *  - No cross-contamination between controlled and uncontrolled modes
 *
 * Implementation notes:
 *  - SectionBorder renders two collapse buttons (desktop + mobile views).
 *    Tests click the first one returned by `getAllByRole`.
 *  - @moix197/validation is mocked because its package.json specifies
 *    "main": "index.ts" but the file only exists as "index.js", causing Vite
 *    module resolution to fail. The alias in vitest.config.ts points to
 *    index.js; the vi.mock here ensures the barrel itself resolves cleanly.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import React from "react";

// ---------------------------------------------------------------------------
// Stub out packages that cannot resolve in the jsdom test environment.
// These are transitive dependencies pulled in through SolidButton →
// GeneralButtons → QuickMenuWithIcons etc. The stubs provide the minimum
// surface so the import chain resolves without hitting backend-only code.
// ---------------------------------------------------------------------------

vi.mock("@moix197/dashboard", () => ({
    DashboardDataContext: React.createContext(null),
    useDashboardData: vi.fn(),
    prefetchItemBundle: vi.fn(),
    useDeferredCommit: vi.fn(() => ({ commit: vi.fn() })),
}));

vi.mock("@moix197/notifications", () => ({
    useNotificationActions: vi.fn(() => ({
        sendSuccessNotification: vi.fn(),
        sendErrorNotification: vi.fn(),
    })),
}));

vi.mock("@moix197/workspaces", () => ({
    useTenantData: vi.fn(() => ({ activeTenant: null, activeUserTenant: null })),
}));

// ---------------------------------------------------------------------------
// Import SectionBorder after mocks are hoisted
// ---------------------------------------------------------------------------

import { SectionBorder } from "../components/borders/SectionBorder";

// ---------------------------------------------------------------------------
// Minimal stub for window.matchMedia (jsdom does not implement it)
// ---------------------------------------------------------------------------

beforeEach(() => {
    localStorage.clear();

    Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
            matches: false,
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
// Helpers
// ---------------------------------------------------------------------------

function renderSection(props: React.ComponentProps<typeof SectionBorder>) {
    return render(<SectionBorder {...props}>Content</SectionBorder>);
}

/**
 * SectionBorder renders two toggle buttons (desktop + mobile).
 * We click the first one (desktop) which is sufficient to trigger the
 * open/close state and persistence callbacks.
 */
function clickFirstCollapseButton(namePattern: RegExp) {
    const buttons = screen.getAllByRole("button", { name: namePattern });
    act(() => {
        fireEvent.click(buttons[0]);
    });
}

// ---------------------------------------------------------------------------
// Controlled mode (getPersistedState + onPersistState provided)
// ---------------------------------------------------------------------------

describe("controlled mode (getPersistedState + onPersistState provided)", () => {
    it("calls getPersistedState with sectionId to seed initial state", () => {
        const getPersistedState = vi.fn().mockReturnValue(true);
        const onPersistState = vi.fn();

        renderSection({
            title: "Stats",
            collapsible: true,
            sectionId: "statsPanel",
            persistState: true,
            getPersistedState,
            onPersistState,
        });

        expect(getPersistedState).toHaveBeenCalledWith("statsPanel");
    });

    it("renders the section open when getPersistedState returns true", () => {
        const getPersistedState = vi.fn().mockReturnValue(true);
        const onPersistState = vi.fn();

        renderSection({
            title: "Stats",
            collapsible: true,
            sectionId: "statsPanel",
            persistState: true,
            getPersistedState,
            onPersistState,
        });

        // The collapsible root element has data-state="open"
        const openEl = document.querySelector("[data-state='open']");
        expect(openEl).not.toBeNull();
    });

    it("renders the section closed when getPersistedState returns false", () => {
        const getPersistedState = vi.fn().mockReturnValue(false);
        const onPersistState = vi.fn();

        renderSection({
            title: "Stats",
            collapsible: true,
            sectionId: "statsPanel",
            persistState: true,
            getPersistedState,
            onPersistState,
        });

        const closedEl = document.querySelector("[data-state='closed']");
        expect(closedEl).not.toBeNull();
    });

    it("calls onPersistState with sectionId and false when toggled from open to closed", () => {
        const getPersistedState = vi.fn().mockReturnValue(true);
        const onPersistState = vi.fn();

        renderSection({
            title: "Stats Panel",
            collapsible: true,
            sectionId: "statsPanel",
            persistState: true,
            getPersistedState,
            onPersistState,
        });

        clickFirstCollapseButton(/collapse stats panel section/i);

        expect(onPersistState).toHaveBeenCalledWith("statsPanel", false);
    });

    it("calls onPersistState with sectionId and true when toggled from closed to open", () => {
        const getPersistedState = vi.fn().mockReturnValue(false);
        const onPersistState = vi.fn();

        renderSection({
            title: "Stats Panel",
            collapsible: true,
            sectionId: "statsPanel",
            persistState: true,
            getPersistedState,
            onPersistState,
        });

        clickFirstCollapseButton(/expand stats panel section/i);

        expect(onPersistState).toHaveBeenCalledWith("statsPanel", true);
    });

    it("does NOT write to localStorage in controlled mode", () => {
        const getPersistedState = vi.fn().mockReturnValue(true);
        const onPersistState = vi.fn();

        renderSection({
            title: "Stats Panel",
            collapsible: true,
            sectionId: "statsPanel",
            persistState: true,
            getPersistedState,
            onPersistState,
        });

        clickFirstCollapseButton(/collapse stats panel section/i);

        expect(localStorage.getItem("section_statsPanel_expanded")).toBeNull();
    });
});

// ---------------------------------------------------------------------------
// Uncontrolled mode (no callbacks — falls back to localStorage)
// ---------------------------------------------------------------------------

describe("uncontrolled mode (no callbacks provided)", () => {
    it("defaults to open (defaultExpanded=true) when localStorage has no entry", () => {
        renderSection({
            title: "Stats",
            collapsible: true,
            sectionId: "statsPanel",
            persistState: true,
        });

        const openEl = document.querySelector("[data-state='open']");
        expect(openEl).not.toBeNull();
    });

    it("reads initial collapsed state from localStorage", () => {
        localStorage.setItem("section_statsPanel_expanded", "false");

        renderSection({
            title: "Stats",
            collapsible: true,
            sectionId: "statsPanel",
            persistState: true,
        });

        const closedEl = document.querySelector("[data-state='closed']");
        expect(closedEl).not.toBeNull();
    });

    it("writes collapsed state to localStorage when toggled", () => {
        renderSection({
            title: "Stats Panel",
            collapsible: true,
            sectionId: "statsPanel",
            persistState: true,
        });

        clickFirstCollapseButton(/collapse stats panel section/i);

        const stored = localStorage.getItem("section_statsPanel_expanded");
        expect(stored).toBe("false");
    });
});

// ---------------------------------------------------------------------------
// Partial props — falls back to localStorage when both callbacks are not provided
// ---------------------------------------------------------------------------

describe("partial props — falls back gracefully when only one callback is provided", () => {
    it("falls back to localStorage when only getPersistedState is provided (no onPersistState)", () => {
        // localStorage says closed
        localStorage.setItem("section_myBox_expanded", "false");
        // callback would say open — but should NOT be used (only one callback provided)
        const getPersistedState = vi.fn().mockReturnValue(true);

        renderSection({
            title: "My Box",
            collapsible: true,
            sectionId: "myBox",
            persistState: true,
            getPersistedState,
            // onPersistState intentionally omitted — falls back to uncontrolled mode
        });

        // Must be closed (from localStorage), not open (from callback)
        const closedEl = document.querySelector("[data-state='closed']");
        expect(closedEl).not.toBeNull();
    });
});
