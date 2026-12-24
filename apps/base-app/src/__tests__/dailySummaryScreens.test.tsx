// @vitest-environment jsdom
/** The switch in the settings and the page behind the unsubscribe link, as people see them. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

const { getCall, postCall, showNotification, language, workspacePreferences } = vi.hoisted(() => ({
    workspacePreferences: { preferences: {}, isLoading: false, failed: false, updatePreference: () => {} },
    getCall: vi.fn(),
    postCall: vi.fn(),
    showNotification: vi.fn(),
    language: { locale: "en" },
}));
vi.mock("@moix197/base-ui", () => {
    const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
    return {
        getCall,
        postCall,
        Card: Box, CardHeader: Box, CardTitle: Box, CardContent: Box, SectionBorder: Box, CategoryPageHeader: () => null,
        SolidButton: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => <button onClick={onClick}>{children}</button>,
        Switch: ({ checked, onCheckedChange, ...rest }: { checked: boolean; onCheckedChange: (on: boolean) => void }) => (
            <button role="switch" aria-checked={checked} onClick={() => onCheckedChange(!checked)} {...rest} />
        ),
    };
});
vi.mock("@moix197/dashboard", async () => ({
    DashboardDataContext: (await import("react")).createContext({}),
    ListLoadError: () => <p>not loaded</p>,
    useUserPreferences: () => workspacePreferences,
}));
vi.mock("@moix197/forms", () => ({ BasicForm: () => <form /> }));
vi.mock("@moix197/notifications", () => ({ useNotificationActions: () => ({ showNotification }) }));
vi.mock("@moix197/i18n", async (importActual) => ({
    ...(await importActual<object>()),
    useLocale: () => language,
}));

import UserPreferencesPage from "@/app/dashboard/[tenantSlug]/settings/preferences/page";
import { DailySummarySwitch } from "@/components/DailySummarySwitch";
import { DailySummaryUnsubscribe } from "@/components/DailySummaryUnsubscribe";

const FAILED = { err: true, message: "no" };
const stateOf = (element: HTMLElement) => element.getAttribute("aria-checked");

beforeEach(() => {
    vi.resetAllMocks();
    language.locale = "en";
});
afterEach(cleanup);

describe("the switch", () => {
    it.each([true, false])("shows the stored state (%s), none before it is known", async (enabled) => {
        getCall.mockResolvedValue({ err: false, enabled, isSending: true });
        render(<DailySummarySwitch />);
        expect(screen.queryByRole("switch")).toBeNull();
        expect(stateOf(await screen.findByRole("switch", { name: "Daily summary email" }))).toBe(String(enabled));
        expect(postCall).not.toHaveBeenCalled();
    });

    it("moves to what the server stored", async () => {
        getCall.mockResolvedValue({ err: false, enabled: true, isSending: true });
        postCall.mockResolvedValue({ err: false, enabled: false, isSending: true });
        render(<DailySummarySwitch />);
        fireEvent.click(await screen.findByRole("switch"));
        await waitFor(() => expect(stateOf(screen.getByRole("switch"))).toBe("false"));
        expect(postCall).toHaveBeenCalledExactlyOnceWith("/api/account/daily-summary", { enabled: false });
        expect(showNotification).not.toHaveBeenCalled();
    });

    it("stays where it was and says so when saving fails", async () => {
        getCall.mockResolvedValue({ err: false, enabled: true, isSending: true });
        postCall.mockResolvedValue(FAILED);
        render(<DailySummarySwitch />);
        fireEvent.click(await screen.findByRole("switch"));
        await waitFor(() => expect(showNotification).toHaveBeenCalledWith({ err: true, message: "Your change was not saved. Please try again." }));
        expect(stateOf(screen.getByRole("switch"))).toBe("true");
    });

    it("shows no position when the state could not be read", async () => {
        getCall.mockResolvedValue(FAILED);
        render(<DailySummarySwitch />);
        expect(await screen.findByRole("alert")).toBeTruthy();
        expect(screen.queryByRole("switch")).toBeNull();
    });

    it("is in Spanish too, and says when the app is not sending", async () => {
        language.locale = "es";
        getCall.mockResolvedValue({ err: false, enabled: true, isSending: false });
        render(<DailySummarySwitch />);
        expect(await screen.findByRole("switch", { name: "Correo con el resumen diario" })).toBeTruthy();
        expect(screen.getByText(/no está enviando el resumen/)).toBeTruthy();
    });
});

it.each([false, true])("the switch is on the settings screen, also when the other settings failed to load (%s)", async (failed) => {
    workspacePreferences.failed = failed;
    getCall.mockResolvedValue({ err: false, enabled: true, isSending: true });
    render(<UserPreferencesPage />);
    expect(await screen.findByRole("switch", { name: "Daily summary email" })).toBeTruthy();
    expect(screen.queryByText("not loaded") !== null).toBe(failed);
});

describe("the page behind the link", () => {
    const ENDPOINT = "/api/unsubscribe/daily-summary?token=abc";

    it("does nothing until the button is pressed, then links to the settings", async () => {
        postCall.mockResolvedValue({ err: false });
        render(<DailySummaryUnsubscribe endpoint={ENDPOINT} />);
        expect(postCall).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Yes, stop it" }));
        expect(await screen.findByText("You are unsubscribed")).toBeTruthy();
        expect(postCall).toHaveBeenCalledExactlyOnceWith(ENDPOINT, {});
        expect(screen.getByRole("link", { name: "Open my settings" }).getAttribute("href")).toBe("/dashboard/settings");
        expect(screen.queryByRole("button")).toBeNull();
    });

    it.each([FAILED, undefined])("does not claim success when it failed (%j), and can be tried again", async (answer) => {
        postCall.mockResolvedValueOnce(answer).mockResolvedValueOnce({ err: false });
        render(<DailySummaryUnsubscribe endpoint={ENDPOINT} />);
        fireEvent.click(screen.getByRole("button"));
        expect(await screen.findByRole("alert")).toBeTruthy();
        expect(screen.queryByText("You are unsubscribed")).toBeNull();
        fireEvent.click(screen.getByRole("button"));
        expect(await screen.findByText("You are unsubscribed")).toBeTruthy();
    });

    it("a bad link has no button, only the way to the settings", () => {
        language.locale = "es";
        render(<DailySummaryUnsubscribe endpoint={null} />);
        expect(screen.getByText("Este enlace no funciona")).toBeTruthy();
        expect(screen.queryByRole("button")).toBeNull();
        expect(screen.getByRole("link", { name: "Abrir mis ajustes" })).toBeTruthy();
    });
});
