/**
 * SectionBorder controlled-mode load-time re-sync tests
 *
 * The preferences doc may not be loaded when SectionBorder mounts, so
 * `getInitialState` seeds the default-open value. Once the fetch resolves,
 * `getPersistedState`'s return value transitions and a value-keyed effect
 * re-syncs `isExpanded`. These tests cover:
 *
 *  (a) Re-sync flips a box to persisted-closed after mount (value transition).
 *  (b) Re-sync does NOT clobber an in-flight user toggle (value unchanged → skip).
 *  (c) Uncontrolled (localStorage) path is unaffected by the re-sync effect.
 *  (d) StrictMode double-invoke is idempotent.
 *
 * Mock setup mirrors SectionBorder.test.tsx — the SolidButton import chain
 * pulls in packages that do not resolve in the jsdom test environment.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import React from "react";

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

import { SectionBorder } from "../components/borders/SectionBorder";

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

function clickFirstCollapseButton(namePattern: RegExp) {
    const buttons = screen.getAllByRole("button", { name: namePattern });
    act(() => {
        fireEvent.click(buttons[0]!);
    });
}

// ---------------------------------------------------------------------------
// (a) Re-sync flips box to persisted-closed after the doc resolves
// ---------------------------------------------------------------------------

describe("re-sync on preferences load (value transition)", () => {
    it("flips an open box to closed when getPersistedState transitions true → false", () => {
        const onPersistState = vi.fn();
        // Doc not loaded yet → default open.
        const { rerender } = render(
            <SectionBorder
                title="Stats"
                collapsible
                sectionId="statsPanel"
                persistState
                getPersistedState={() => true}
                onPersistState={onPersistState}
            >
                Content
            </SectionBorder>,
        );

        expect(document.querySelector("[data-state='open']")).not.toBeNull();

        // Doc resolves: box was closed in the DB.
        rerender(
            <SectionBorder
                title="Stats"
                collapsible
                sectionId="statsPanel"
                persistState
                getPersistedState={() => false}
                onPersistState={onPersistState}
            >
                Content
            </SectionBorder>,
        );

        expect(document.querySelector("[data-state='closed']")).not.toBeNull();
        // Re-sync is silent — it must not fire the persist callback.
        expect(onPersistState).not.toHaveBeenCalled();
    });
});

// ---------------------------------------------------------------------------
// (b) Re-sync does NOT clobber an in-flight user toggle
// ---------------------------------------------------------------------------

describe("re-sync does not clobber an in-flight user toggle", () => {
    it("keeps the box closed after a user collapse when persistedValue is unchanged", () => {
        // getPersistedState returns the same `true` across every render (the
        // store has not flipped). A value-keyed effect must not re-run and
        // re-open the box the user just collapsed.
        const getPersistedState = () => true;
        const onPersistState1 = vi.fn();
        const onPersistState2 = vi.fn();

        const { rerender } = render(
            <SectionBorder
                title="Stats Panel"
                collapsible
                sectionId="statsPanel"
                persistState
                getPersistedState={getPersistedState}
                onPersistState={onPersistState1}
            >
                Content
            </SectionBorder>,
        );

        expect(document.querySelector("[data-state='open']")).not.toBeNull();

        // User collapses the box.
        clickFirstCollapseButton(/collapse stats panel section/i);
        expect(document.querySelector("[data-state='closed']")).not.toBeNull();

        // A parent re-render (new callback identity, same persistedValue) must
        // not retrigger the effect and clobber the collapse.
        rerender(
            <SectionBorder
                title="Stats Panel"
                collapsible
                sectionId="statsPanel"
                persistState
                getPersistedState={getPersistedState}
                onPersistState={onPersistState2}
            >
                Content
            </SectionBorder>,
        );

        expect(document.querySelector("[data-state='closed']")).not.toBeNull();
    });
});

// ---------------------------------------------------------------------------
// (c) Uncontrolled (localStorage) path unaffected by the re-sync effect
// ---------------------------------------------------------------------------

describe("uncontrolled path unaffected", () => {
    it("reads localStorage and stays closed across re-renders (no controlled callbacks)", () => {
        localStorage.setItem("section_myBox_expanded", "false");

        const { rerender } = render(
            <SectionBorder title="My Box" collapsible sectionId="myBox" persistState>
                Content
            </SectionBorder>,
        );

        expect(document.querySelector("[data-state='closed']")).not.toBeNull();

        // Re-render — persistedValue is null in uncontrolled mode, so the
        // re-sync effect early-returns and never touches the state.
        rerender(
            <SectionBorder title="My Box" collapsible sectionId="myBox" persistState>
                Content
            </SectionBorder>,
        );

        expect(document.querySelector("[data-state='closed']")).not.toBeNull();
    });
});

// ---------------------------------------------------------------------------
// (d) StrictMode double-invoke is idempotent
// ---------------------------------------------------------------------------

describe("StrictMode idempotency", () => {
    it("final state equals persistedValue under double-invoked effects", () => {
        const onPersistState = vi.fn();
        render(
            <React.StrictMode>
                <SectionBorder
                    title="Strict"
                    collapsible
                    sectionId="strictSection"
                    persistState
                    getPersistedState={() => false}
                    onPersistState={onPersistState}
                >
                    Content
                </SectionBorder>
            </React.StrictMode>,
        );

        expect(document.querySelector("[data-state='closed']")).not.toBeNull();
        expect(onPersistState).not.toHaveBeenCalled();
    });
});
