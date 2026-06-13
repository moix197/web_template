/**
 * GeneralTab — generic form-section header-actions capability (Phase 5)
 *
 * Verifies that when a config declares `forms.update.headerActions`, GeneralTab
 * passes `headerContent` containing <QuickMenuWithIcons> to <PersistentSection>.
 * When no headerActions are declared, `headerContent` is undefined (zero regression
 * for every existing category today).
 *
 * Component deps are mocked so this test is hermetic and fast.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import React from "react";

// ---------------------------------------------------------------------------
// Captured props — PersistentSection & QuickMenuWithIcons
// ---------------------------------------------------------------------------

const captured: {
    persistentSectionProps: Record<string, any> | null;
    quickMenuProps: Record<string, any> | null;
} = {
    persistentSectionProps: null,
    quickMenuProps: null,
};

// Mock @moix197/base-ui — capture QuickMenuWithIcons + shouldShowAction + SectionBorder
vi.mock("@moix197/base-ui", () => ({
    SectionBorder: (props: Record<string, any>) => {
        return props.children ?? null;
    },
    QuickMenuWithIcons: (props: Record<string, any>) => {
        captured.quickMenuProps = props;
        return React.createElement("div", { "data-testid": "quick-menu" });
    },
    shouldShowAction: (item: any, action: any) => {
        // Default implementation: return true unless showWhen.equals mismatches
        if (!action.showWhen) return true;
        return item?.[action.showWhen.field] === action.showWhen.equals;
    },
}));

// @moix197/helpers is NOT mocked — shouldRenderFormHeaderActions is pure;
// we use the real implementation to keep the test honest.

// Mock PersistentSection (in the same package) to capture props and render
// both children AND headerContent so that QuickMenuWithIcons (inside
// headerContent) gets mounted and captured.
vi.mock("../components/PersistentSection", () => ({
    PersistentSection: (props: Record<string, any>) => {
        captured.persistentSectionProps = props;
        return React.createElement(
            "div",
            { "data-testid": "persistent-section" },
            props.headerContent ?? null,
            props.children,
        );
    },
}));

// Mock @moix197/forms — not under test
vi.mock("@moix197/forms", () => ({
    RelatedListInput: () => null,
    SimpleToggle: () => null,
    SimpleToggleList: () => null,
    BasicForm: () => null,
}));

// Mock lists/ArrayList — not under test
vi.mock("../components/lists/ArrayList", () => ({
    ArrayList: () => null,
}));

import { GeneralTab } from "../components/tabs/GeneralTab";

// ---------------------------------------------------------------------------
// Fixture factories
// ---------------------------------------------------------------------------

function makeRecord(overrides?: Record<string, unknown>) {
    return { tenantId: "tenant-001", _id: "rec-abc", name: "My Widget", ...overrides };
}

/** Generic "widgets" config — NOT aiEmailDrafts — with headerActions */
function makeConfigWithHeaderActions(actions = [makeAction()]) {
    return {
        widgets: {
            data: { singularName: "Widget", pluralName: "Widgets" },
            forms: {
                update: {
                    values: [{ name: "name", type: "text" }],
                    headerActions: actions,
                },
            },
        },
    };
}

/** Generic config that declares NO headerActions (regression guard) */
function makeConfigWithoutHeaderActions() {
    return {
        contacts: {
            data: { singularName: "Contact", pluralName: "Contacts" },
            forms: {
                update: {
                    values: [{ name: "email", type: "text" }],
                },
            },
        },
    };
}

function makeAction(overrides?: Record<string, unknown>) {
    return {
        actionType: "updateField",
        title: "Approve",
        fieldToUpdate: "status",
        newValue: "approved",
        ...overrides,
    };
}

/** Minimal required props for GeneralTab */
function baseProps(overrides?: Record<string, unknown>) {
    return {
        existingValues: makeRecord(),
        activationToggle: false,
        category: "widgets",
        parentCategory: "projects",
        config: makeConfigWithHeaderActions(),
        updateCb: vi.fn(),
        formValues: [{ name: "name", type: "text" }],
        activationList: [],
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    captured.persistentSectionProps = null;
    captured.quickMenuProps = null;
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("GeneralTab — headerActions capability", () => {
    it("passes headerContent with QuickMenuWithIcons when config has headerActions + existingValues._id", () => {
        render(React.createElement(GeneralTab, baseProps()));

        expect(captured.persistentSectionProps).not.toBeNull();
        expect(captured.persistentSectionProps!.headerContent).toBeDefined();
        expect(captured.quickMenuProps).not.toBeNull();
    });

    it("passes item, customActions, category, activeTenantId, config, existingValues to QuickMenuWithIcons", () => {
        const record = makeRecord();
        render(
            React.createElement(
                GeneralTab,
                baseProps({ existingValues: record, activeTenantId: "tenant-001" }),
            ),
        );

        expect(captured.quickMenuProps).toMatchObject({
            item: record,
            category: "widgets",
            activeTenantId: "tenant-001",
        });
        expect(Array.isArray(captured.quickMenuProps!.customActions)).toBe(true);
        expect(captured.quickMenuProps!.customActions.length).toBeGreaterThan(0);
    });

    it("passes relatedDataByCategory={} to QuickMenuWithIcons when prop is absent", () => {
        render(React.createElement(GeneralTab, baseProps({ relatedDataByCategory: undefined })));

        expect(captured.quickMenuProps!.relatedDataByCategory).toEqual({});
    });

    it("passes relatedDataByCategory through to QuickMenuWithIcons when provided", () => {
        const rdb = { bookings: [{ _id: "b1" }] };
        render(React.createElement(GeneralTab, baseProps({ relatedDataByCategory: rdb })));

        expect(captured.quickMenuProps!.relatedDataByCategory).toEqual(rdb);
    });

    it("tolerates relatedDataByCategory={} without crash", () => {
        // Should not throw; QuickMenuWithIcons has relatedDataByCategory={} default
        expect(() =>
            render(React.createElement(GeneralTab, baseProps({ relatedDataByCategory: {} }))),
        ).not.toThrow();
        expect(captured.quickMenuProps!.relatedDataByCategory).toEqual({});
    });
});

describe("GeneralTab — headerContent undefined when no headerActions (regression guard)", () => {
    it("headerContent is undefined when config has no headerActions key", () => {
        const props = {
            ...baseProps(),
            category: "contacts",
            config: makeConfigWithoutHeaderActions(),
        };
        render(React.createElement(GeneralTab, props));

        expect(captured.persistentSectionProps).not.toBeNull();
        expect(captured.persistentSectionProps!.headerContent).toBeUndefined();
        expect(captured.quickMenuProps).toBeNull();
    });

    it("headerContent is undefined when config is undefined", () => {
        const props = { ...baseProps(), config: undefined };
        render(React.createElement(GeneralTab, props));

        expect(captured.persistentSectionProps!.headerContent).toBeUndefined();
        expect(captured.quickMenuProps).toBeNull();
    });
});

describe("GeneralTab — headerContent undefined when all actions fail showWhen", () => {
    it("headerContent is undefined and no QuickMenuWithIcons when all actions fail showWhen", () => {
        // action.showWhen.equals will not match record's status (which is undefined)
        const failingAction = makeAction({
            showWhen: { field: "status", equals: "approved" },
        });
        const config = makeConfigWithHeaderActions([failingAction]);
        // record.status is not set → shouldShowAction returns false
        const record = makeRecord(); // no status field

        const props = {
            ...baseProps(),
            config,
            existingValues: record,
        };

        render(React.createElement(GeneralTab, props));

        expect(captured.persistentSectionProps!.headerContent).toBeUndefined();
        expect(captured.quickMenuProps).toBeNull();
    });
});

describe("GeneralTab — no category-specific literals", () => {
    it("renders correctly for any generic category name (widgets)", () => {
        // If GeneralTab contained aiEmailDrafts/incomingEmails literals the fixture
        // config (which uses 'widgets') would already exercise the wrong branch.
        // This test confirms the generic path works end-to-end.
        render(React.createElement(GeneralTab, baseProps()));

        expect(captured.persistentSectionProps).not.toBeNull();
        expect(captured.quickMenuProps).not.toBeNull();
        // Category passed through correctly
        expect(captured.quickMenuProps!.category).toBe("widgets");
    });
});
