/**
 * CustomActionButtons unit tests
 *
 * Covers:
 *  - Renders correct buttons per visible actions
 *  - Hides buttons when shouldShowAction returns false
 *  - Marks button disabled when shouldDisableAction returns true
 *  - Fires handleAction on click
 *  - Shows loading state when item is in flight
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";

// ---------------------------------------------------------------------------
// Stub external packages that cannot resolve in jsdom
// ---------------------------------------------------------------------------

vi.mock("@moix197/dashboard", () => ({
    DashboardDataContext: React.createContext(null),
    useDashboardData: vi.fn(),
    prefetchItemBundle: vi.fn(),
    useDeferredCommit: vi.fn(() => ({ commit: vi.fn() })),
}));

vi.mock("@moix197/notifications", () => ({
    useNotificationActions: vi.fn(() => ({
        showNotification: vi.fn(),
        sendSuccessNotification: vi.fn(),
        sendErrorNotification: vi.fn(),
    })),
}));

vi.mock("@moix197/workspaces", () => ({
    useTenantData: vi.fn(() => ({ activeTenant: null, activeUserTenant: null })),
}));

// ---------------------------------------------------------------------------
// Mock helpers — shouldDisableAction and shouldShowAction
// ---------------------------------------------------------------------------

vi.mock("@moix197/helpers", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@moix197/helpers")>();
    return {
        ...actual,
        shouldDisableAction: vi.fn(() => false),
    };
});

vi.mock("../helpers/shouldShowAction", () => ({
    shouldShowAction: vi.fn(() => true),
}));

// ---------------------------------------------------------------------------
// Mock useCustomActionHandler to avoid real fetch/state logic
// ---------------------------------------------------------------------------

const mockHandleAction = vi.fn();
const mockLoadingItems: Record<string, boolean> = {};

vi.mock("../helpers/useCustomActionHandler", () => ({
    useCustomActionHandler: vi.fn(() => ({
        handleAction: mockHandleAction,
        loadingItems: mockLoadingItems,
    })),
}));

// ---------------------------------------------------------------------------
// Import after mocks are hoisted
// ---------------------------------------------------------------------------

import { CustomActionButtons } from "../components/others/CustomActionButtons";
import * as helpersModule from "@moix197/helpers";
import { shouldShowAction } from "../helpers/shouldShowAction";
import { useCustomActionHandler } from "../helpers/useCustomActionHandler";

// ---------------------------------------------------------------------------
// window.matchMedia stub (jsdom does not implement it)
// ---------------------------------------------------------------------------

beforeEach(() => {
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

    // Reset mocks between tests
    vi.mocked(mockHandleAction).mockReset();
    vi.mocked(helpersModule.shouldDisableAction).mockReturnValue(false);
    vi.mocked(shouldShowAction).mockReturnValue(true);
    // Clear loadingItems
    Object.keys(mockLoadingItems).forEach((k) => delete mockLoadingItems[k]);
});

afterEach(() => {
    vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const makeItem = (overrides = {}) => ({
    _id: "item-1",
    name: "Test Item",
    status: "pending",
    tenantId: "tenant-1",
    ...overrides,
});

const makeAction = (overrides = {}) => ({
    label: { en: "Approve", es: "Aprobar" },
    color: "green",
    actionType: "updateField",
    field: "status",
    value: "approved",
    ...overrides,
});

const defaultProps = {
    item: makeItem(),
    actions: [makeAction()],
    activeTenantId: "tenant-1",
    category: "bookings",
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("CustomActionButtons", () => {
    it("renders correct buttons per visible actions", () => {
        const actions = [
            makeAction({ label: { en: "Approve", es: "Aprobar" } }),
            makeAction({ label: { en: "Reject", es: "Rechazar" }, color: "red" }),
        ];

        render(<CustomActionButtons {...defaultProps} actions={actions} />);

        expect(screen.getByText("Approve")).toBeDefined();
        expect(screen.getByText("Reject")).toBeDefined();
    });

    it("hides buttons when shouldShowAction returns false", () => {
        vi.mocked(shouldShowAction).mockReturnValue(false);

        const actions = [makeAction({ label: { en: "Approve", es: "Aprobar" } })];

        render(<CustomActionButtons {...defaultProps} actions={actions} />);

        expect(screen.queryByText("Approve")).toBeNull();
    });

    it("marks button disabled when shouldDisableAction returns true", () => {
        vi.mocked(helpersModule.shouldDisableAction).mockReturnValue(true);

        const actions = [makeAction({ label: { en: "Approve", es: "Aprobar" } })];

        render(<CustomActionButtons {...defaultProps} actions={actions} />);

        const button = screen.getByText("Approve").closest("button");
        expect(button).toBeDefined();
        expect(button?.disabled).toBe(true);
    });

    it("fires handleAction on click", () => {
        const item = makeItem();
        const action = makeAction({ label: { en: "Approve", es: "Aprobar" } });

        render(
            <CustomActionButtons
                {...defaultProps}
                item={item}
                actions={[action]}
            />
        );

        const button = screen.getByText("Approve");
        fireEvent.click(button);

        expect(mockHandleAction).toHaveBeenCalledWith(item, action);
    });

    it("shows loading state when item is in flight", () => {
        const item = makeItem({ _id: "item-loading" });

        // Re-mock with updated loadingItems for this test
        vi.mocked(useCustomActionHandler).mockReturnValue({
            handleAction: mockHandleAction,
            loadingItems: { "item-loading": true },
        });

        const action = makeAction({ label: { en: "Approve", es: "Aprobar" } });

        render(
            <CustomActionButtons
                {...defaultProps}
                item={item}
                actions={[action]}
            />
        );

        // When isLoading=true, SolidButton renders a spinner and disables the button
        const button = screen.getByRole("button") as HTMLButtonElement;
        expect(button.disabled).toBe(true);
        // Spinner is present (aria-label="Loading")
        expect(screen.getByRole("status")).toBeDefined();
    });

    it("uses en label fallback when label is a plain string", () => {
        const action = makeAction({ label: "Plain Label" });

        render(<CustomActionButtons {...defaultProps} actions={[action]} />);

        expect(screen.getByText("Plain Label")).toBeDefined();
    });

    it("passes relatedDataByCategory and userTenant to shouldDisableAction", () => {
        const relatedDataByCategory = { venues: [{ _id: "v1" }] };
        const userTenant = { _id: "ut-1", role: "admin" };
        const action = makeAction({ label: { en: "Approve", es: "Aprobar" } });
        const item = makeItem();

        render(
            <CustomActionButtons
                {...defaultProps}
                item={item}
                actions={[action]}
                relatedDataByCategory={relatedDataByCategory}
                userTenant={userTenant}
            />
        );

        expect(helpersModule.shouldDisableAction).toHaveBeenCalledWith(
            action,
            item,
            relatedDataByCategory,
            userTenant
        );
    });

    it("does not render confirm props when confirmModal.active is false", () => {
        const action = makeAction({
            label: { en: "Approve", es: "Aprobar" },
            confirmModal: { active: false, titleText: "Are you sure?" },
        });

        render(<CustomActionButtons {...defaultProps} actions={[action]} />);

        // Button should still render without confirm modal wiring
        expect(screen.getByText("Approve")).toBeDefined();
    });

    it("wires confirm modal when confirmModal.active is true and not disabled", () => {
        const action = makeAction({
            label: { en: "Delete", es: "Eliminar" },
            confirmModal: {
                active: true,
                titleText: "Confirm delete?",
                bodyText: "This cannot be undone.",
                confirmText: "Yes, delete",
                closeText: "Cancel",
            },
        });

        render(<CustomActionButtons {...defaultProps} actions={[action]} />);

        expect(screen.getByText("Delete")).toBeDefined();
    });

    it("renders wrapper div with custom className", () => {
        const { container } = render(
            <CustomActionButtons
                {...defaultProps}
                className="custom-class"
            />
        );

        const wrapper = container.firstChild as HTMLElement;
        expect(wrapper.classList.contains("custom-class")).toBe(true);
    });
});
