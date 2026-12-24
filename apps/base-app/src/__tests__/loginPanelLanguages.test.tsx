// @vitest-environment jsdom
/** The app's texts next to the sign-in form, in both languages or as plain text. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@moix197/base-ui", () => {
    const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
    return { Card: Box, CardHeader: Box, CardTitle: Box, CardDescription: Box, CardContent: Box, SolidButton: Box };
});
vi.mock("@moix197/notifications", () => ({
    Notification: () => null,
    NotificationContainer: ({ children }: { children?: ReactNode }) => children,
    useNotificationActions: () => ({ showNotification: vi.fn() }),
}));
vi.mock("@/components/auth/PwaOAuthButton", () => ({ PwaOAuthButton: () => null }));
vi.mock("@moix197/forms/src/components/InputText", () => ({ default: () => null }));
vi.mock("@moix197/product", async (importActual) => ({
    ...(await importActual<object>()),
    signInPanel: {
        title: { en: "Orders in one place", es: "Pedidos en un solo lugar" },
        subtitle: "Plain subtitle",
        features: [{ icon: () => null, title: { en: "Visits", es: "Visitas" }, description: { en: "When it is done", es: "Cuándo se hace" } }],
    },
}));

import LoginPage from "@/app/login/page";
import { LocaleProvider } from "@moix197/i18n";

beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it.each([
    ["en" as const, ["Orders in one place", "Plain subtitle", "Visits", "When it is done"]],
    ["es" as const, ["Pedidos en un solo lugar", "Plain subtitle", "Visitas", "Cuándo se hace"]],
])("shows the panel in the visitor's language (%s)", (locale, texts) => {
    render(<LocaleProvider initialLocale={locale}><LoginPage /></LocaleProvider>);
    for (const text of texts) expect(screen.getByText(text)).toBeTruthy();
});
