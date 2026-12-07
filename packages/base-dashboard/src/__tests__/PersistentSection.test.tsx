/**
 * PersistentSection unit tests
 *
 * PersistentSection is a thin wrapper that wires SectionBorder's controlled
 * persistence callbacks to the `userPreferences` document. SectionBorder is
 * mocked to capture the props it receives, so a "toggle" is simulated by
 * invoking the captured `onPersistState` callback directly — no DOM needed.
 *
 * Covers:
 *  - Correct wired props passed to SectionBorder (persistState, sectionId,
 *    callback identities).
 *  - Toggle fires `updatePreference` with `buildBoxPatch` output — and not on mount.
 *  - `isLoading` guard suppresses writes before the doc resolves.
 *  - StrictMode double-invoke produces 0 mount writes / 1 write per toggle.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import React, { type ComponentProps } from "react";
import type { SectionBorder as SectionBorderComponent } from "@moix197/base-ui";

// --- Captured SectionBorder props ------------------------------------------
const captured: {
    props: ComponentProps<typeof SectionBorderComponent> | null;
} = { props: null };

vi.mock("@moix197/base-ui", () => ({
    SectionBorder: (props: ComponentProps<typeof SectionBorderComponent>) => {
        captured.props = props;
        return null;
    },
}));

// --- helpers: sparse box helpers -------------------------------------------
type BoxPrefs = { boxes?: Record<string, boolean> } | undefined;
const buildBoxPatch = vi.fn(
    (sectionId: string, closed: boolean) =>
        closed
            ? { path: `boxes.${sectionId}`, value: false }
            : { path: `boxes.${sectionId}`, unset: true },
);
const getBoxState = vi.fn(
    (prefs: BoxPrefs, id: string) => {
        const stored = prefs?.boxes?.[id];
        return stored === undefined ? true : stored;
    },
);

vi.mock("@moix197/helpers", () => ({
    buildBoxPatch: (sectionId: string, closed: boolean) =>
        buildBoxPatch(sectionId, closed),
    getBoxState: (prefs: BoxPrefs, id: string) => getBoxState(prefs, id),
}));

// --- useUserPreferences ----------------------------------------------------
const updatePreference = vi.fn();
const useUserPreferencesMock = vi.fn();

vi.mock("../hooks/useUserPreferences", () => ({
    useUserPreferences: () => useUserPreferencesMock(),
}));

import { PersistentSection } from "../components/PersistentSection";

/**
 * Default hook return — preferences doc fixture carries tenantId +
 * userTenantId per the CLAUDE.md DI-mock requirement (a real userPreferences
 * doc is always tenant-scoped).
 */
function makeHookReturn(overrides: Record<string, unknown> = {}) {
    return {
        preferences: {
            tenantId: "tenant-abc",
            userTenantId: "ut-123",
            theme: "system",
            locale: "",
            boxes: {},
            activeFilterPresets: {},
        },
        updatePreference,
        isLoading: false,
        ...overrides,
    };
}

/** Invokes the `onPersistState` callback PersistentSection handed to SectionBorder. */
function callOnPersistState(id: string, isOpen: boolean): void {
    const onPersistState = captured.props?.onPersistState;
    if (!onPersistState) throw new Error("onPersistState was not passed to SectionBorder");
    onPersistState(id, isOpen);
}

/** Invokes the `getPersistedState` callback PersistentSection handed to SectionBorder. */
function callGetPersistedState(id: string): boolean {
    const getPersistedState = captured.props?.getPersistedState;
    if (!getPersistedState) throw new Error("getPersistedState was not passed to SectionBorder");
    return getPersistedState(id);
}

beforeEach(() => {
    vi.clearAllMocks();
    captured.props = null;
    useUserPreferencesMock.mockReturnValue(makeHookReturn());
});

describe("PersistentSection — wired props", () => {
    it("renders SectionBorder with persistState, sectionId, and function callbacks", () => {
        render(
            <PersistentSection sectionId="projects_tasks" title="Tasks" collapsible>
                Content
            </PersistentSection>,
        );

        expect(captured.props).not.toBeNull();
        expect(captured.props!.persistState).toBe(true);
        expect(captured.props!.sectionId).toBe("projects_tasks");
        expect(typeof captured.props!.getPersistedState).toBe("function");
        expect(typeof captured.props!.onPersistState).toBe("function");
        // Pass-through props preserved.
        expect(captured.props!.title).toBe("Tasks");
        expect(captured.props!.collapsible).toBe(true);
    });

    it("getPersistedState delegates to getBoxState(preferences, id)", () => {
        useUserPreferencesMock.mockReturnValue(
            makeHookReturn({
                preferences: { boxes: { projects_tasks: false } },
            }),
        );

        render(
            <PersistentSection sectionId="projects_tasks" title="Tasks" collapsible>
                Content
            </PersistentSection>,
        );

        const result = callGetPersistedState("projects_tasks");
        expect(getBoxState).toHaveBeenCalledWith(
            expect.objectContaining({ boxes: { projects_tasks: false } }),
            "projects_tasks",
        );
        expect(result).toBe(false);
    });
});

describe("PersistentSection — toggle persistence", () => {
    it("does NOT call updatePreference on mount", () => {
        render(
            <PersistentSection sectionId="projects_tasks" title="Tasks" collapsible>
                Content
            </PersistentSection>,
        );

        expect(updatePreference).not.toHaveBeenCalled();
    });

    it("calls updatePreference with buildBoxPatch output when collapsed (isOpen=false)", () => {
        render(
            <PersistentSection sectionId="projects_tasks" title="Tasks" collapsible>
                Content
            </PersistentSection>,
        );

        // Simulate a collapse: handleOpenChange would call onPersistState(id, false).
        callOnPersistState("projects_tasks", false);

        // closed = !isOpen = true → buildBoxPatch(id, true).
        expect(buildBoxPatch).toHaveBeenCalledWith("projects_tasks", true);
        expect(updatePreference).toHaveBeenCalledTimes(1);
        expect(updatePreference).toHaveBeenCalledWith({
            path: "boxes.projects_tasks",
            value: false,
        });
    });

    it("calls updatePreference with an unset patch when re-opened (isOpen=true)", () => {
        render(
            <PersistentSection sectionId="projects_tasks" title="Tasks" collapsible>
                Content
            </PersistentSection>,
        );

        callOnPersistState("projects_tasks", true);

        expect(buildBoxPatch).toHaveBeenCalledWith("projects_tasks", false);
        expect(updatePreference).toHaveBeenCalledWith({
            path: "boxes.projects_tasks",
            unset: true,
        });
    });

    it("does NOT call updatePreference while isLoading (guard)", () => {
        useUserPreferencesMock.mockReturnValue(
            makeHookReturn({ isLoading: true }),
        );

        render(
            <PersistentSection sectionId="projects_tasks" title="Tasks" collapsible>
                Content
            </PersistentSection>,
        );

        callOnPersistState("projects_tasks", false);

        expect(updatePreference).not.toHaveBeenCalled();
    });
});

describe("PersistentSection — StrictMode", () => {
    it("0 writes on mount, exactly 1 write after one explicit toggle", () => {
        render(
            <React.StrictMode>
                <PersistentSection sectionId="strict_box" title="Strict" collapsible>
                    Content
                </PersistentSection>
            </React.StrictMode>,
        );

        expect(updatePreference).not.toHaveBeenCalled();

        callOnPersistState("strict_box", false);

        expect(updatePreference).toHaveBeenCalledTimes(1);
    });
});
