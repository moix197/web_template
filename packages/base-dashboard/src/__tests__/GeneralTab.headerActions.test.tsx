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
import React, { type ComponentProps } from "react";
import { readProperty } from "@moix197/helpers";
import type {
    CustomActionDef,
    ResolvedConfigTexts,
    UpdateFieldCustomAction,
} from "@moix197/helpers";

/** Config actions as the dashboard context holds them (texts resolved). */
type ResolvedUpdateFieldAction = ResolvedConfigTexts<UpdateFieldCustomAction>;
import type { QuickMenuWithIcons as QuickMenuWithIconsComponent } from "@moix197/base-ui";
import type { PersistentSection as PersistentSectionComponent } from "../components/PersistentSection";
import type { DashboardConfigMap } from "../types/sections.types";
import type { DashboardItem } from "../types/dashboard.types";
import type { UpdateCbFn } from "../types/updateCb";

// ---------------------------------------------------------------------------
// Captured props — PersistentSection & QuickMenuWithIcons
// ---------------------------------------------------------------------------

const captured: {
    persistentSectionProps: ComponentProps<typeof PersistentSectionComponent> | null;
    quickMenuProps: ComponentProps<typeof QuickMenuWithIconsComponent> | null;
} = {
    persistentSectionProps: null,
    quickMenuProps: null,
};

// Mock @moix197/base-ui — capture QuickMenuWithIcons + shouldShowAction + SectionBorder
vi.mock("@moix197/base-ui", () => ({
    SectionBorder: (props: { children?: React.ReactNode }) => {
        return props.children ?? null;
    },
    QuickMenuWithIcons: (props: ComponentProps<typeof QuickMenuWithIconsComponent>) => {
        captured.quickMenuProps = props;
        return React.createElement("div", { "data-testid": "quick-menu" });
    },
    shouldShowAction: (item: unknown, action: CustomActionDef) => {
        // Default implementation: return true unless showWhen.equals mismatches
        if (!action.showWhen) return true;
        return readProperty(item, action.showWhen.field) === action.showWhen.equals;
    },
}));

// @moix197/helpers is NOT mocked — shouldRenderFormHeaderActions is pure;
// we use the real implementation to keep the test honest.

// Mock PersistentSection (in the same package) to capture props and render
// both children AND headerContent so that QuickMenuWithIcons (inside
// headerContent) gets mounted and captured.
vi.mock("../components/PersistentSection", () => ({
    PersistentSection: (props: ComponentProps<typeof PersistentSectionComponent>) => {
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
import { makeDashboardConfig } from "./testConfigs";

// ---------------------------------------------------------------------------
// Fixture factories
// ---------------------------------------------------------------------------

function makeRecord(overrides?: Record<string, unknown>): DashboardItem {
    return { tenantId: "tenant-001", _id: "rec-abc", name: "My Widget", ...overrides };
}

/** Generic "widgets" config — NOT aiEmailDrafts — with headerActions */
function makeConfigWithHeaderActions(
    actions: readonly ResolvedConfigTexts<CustomActionDef>[] = [makeAction()],
): DashboardConfigMap {
    return {
        widgets: makeDashboardConfig("widgets", {
            data: { name: "widgets", singularName: "Widget", pluralName: "Widgets" },
            forms: {
                update: {
                    values: [{ name: "name", type: "text", validation: "text" }],
                    headerActions: actions,
                },
            },
        }),
    };
}

/** Generic config that declares NO headerActions (regression guard) */
function makeConfigWithoutHeaderActions(): DashboardConfigMap {
    return {
        contacts: makeDashboardConfig("contacts", {
            data: { name: "contacts", singularName: "Contact", pluralName: "Contacts" },
            forms: {
                update: {
                    values: [{ name: "email", type: "text", validation: "text" }],
                },
            },
        }),
    };
}

function makeAction(
    overrides?: Partial<ResolvedUpdateFieldAction>,
): ResolvedUpdateFieldAction {
    return {
        actionType: "updateField",
        title: "Approve",
        field: "status",
        value: "approved",
        ...overrides,
    };
}

/** Minimal required props for GeneralTab */
function baseProps(
    overrides?: Partial<ComponentProps<typeof GeneralTab>>,
): ComponentProps<typeof GeneralTab> {
    return {
        existingValues: makeRecord(),
        activationToggle: false,
        category: "widgets",
        parentCategory: "projects",
        config: makeConfigWithHeaderActions(),
        updateCb: vi.fn<UpdateCbFn>(),
        formValues: [{ name: "name", type: "text", validation: "text" }],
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
        expect(captured.quickMenuProps!.customActions?.length).toBeGreaterThan(0);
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
