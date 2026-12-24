import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@moix197/notifications", () => ({
    useNotificationActions: () => ({ showNotification: vi.fn() }),
    notificationFromResponse: (value: unknown) => value,
}));
vi.mock("@moix197/base-ui", () => ({ LoadingCont: () => null }));
const paypal = vi.hoisted(() => ({ state: {} as object }));
vi.mock("@paypal/react-paypal-js", () => ({ usePayPalScriptReducer: () => [paypal.state], PayPalButtons: () => null }));

import { PreAuthLocaleProvider } from "@moix197/i18n";
import { SelectionGrid } from "../components/generic/SelectionGrid";
import { computeItemState } from "../components/generic/utils/computeItemState";
import { PayPalButton } from "../components/payments/PayPalButton";
import type { GridItem, SubscriptionRecord } from "../components/generic/types/selectionGridTypes";

const inLanguage = (locale: "en" | "es", children: ReactNode) =>
    render(<PreAuthLocaleProvider initialLocale={locale}>{children}</PreAuthLocaleProvider>).container.textContent ?? "";

const active: SubscriptionRecord = { _id: "s2", planId: "pro", planName: "Pro", price: 30, interval: "month", status: "active", cancelAt: "2027-01-20T12:00:00Z" };
const scheduled: SubscriptionRecord = { _id: "s3", planId: "basic", planName: "Basic", price: 10, interval: "month", status: "scheduled", scheduledActivationDate: "2027-01-20T12:00:00Z" };
const features = ["a", "b", "c", "d", "e", "f"];
const items: GridItem[] = [
    { _id: "free", name: "Free plan", price: 0, interval: "unlimited" },
    { _id: "basic", name: "Basic", price: 10, interval: "month", features },
    { _id: "pro", name: "Pro", price: 30, interval: "month" },
    { _id: "max", name: "Max", price: 90, interval: "month" },
];
const displayConfig = { titleField: "name", priceField: "price", featuresField: "features" };
const actionConfig = { endpoint: "/x", actionLabel: "-", payload: () => ({}) };
const grid = (
    <SelectionGrid
        items={items} currentItem={active} activeSubscription={active} scheduledSubscription={scheduled}
        pendingSubscriptions={[{ _id: "p1", planId: "max", price: 90, interval: "month" }]}
        displayConfig={displayConfig} actionConfig={actionConfig}
    />
);

describe("the texts of the plan picker", () => {
    it("are Spanish for somebody who reads Spanish", () => {
        const text = inLanguage("es", grid);
        for (const words of ["Tu Pro vence el 20 de enero de 2027", "Pago pendiente", "Cambio de suscripción programado", "Basic se activará el 20 de enero de 2027",
            "Actual", "Programado", "Gratis", "/ mes", "+ 2 características más", "Cancelar el cambio programado", "Primero completa el pago pendiente"])
            expect(text).toContain(words);
        expect(text).not.toMatch(/Your|Current|Scheduled|month|more features|Cancel S|Complete|Payment|will|First/);
    });

    it("stay as they were in English, and name the plan that ends", () => {
        const text = inLanguage("en", grid);
        for (const words of ["Your Pro will expire on January 20, 2027", "Payment Pending", "Scheduled Subscription Change", "Basic will activate on January 20, 2027",
            "Current", "Scheduled", "Free", "/ month", "+ 2 more features", "Cancel Scheduled Change", "Complete Pending Payment First"])
            expect(text).toContain(words);
    });

    it("ask in Spanish before a change", () => {
        const ask = (id: string, scheduledSubscription: SubscriptionRecord | null = null) =>
            computeItemState(items.find(({ _id }) => _id === id)!, displayConfig, actionConfig, { activeSubscription: active, resolvedCurrentItem: active, scheduledSubscription, priceField: "price" }, "es").button.confirmationData;
        expect(ask("basic")).toMatchObject({ titleText: "¿Bajar a Basic?", confirmText: "Confirmar el cambio" });
        expect(ask("basic", scheduled)).toMatchObject({ titleText: "¿Cancelar el cambio programado a Basic?" });
    });

    it("tell in Spanish that PayPal is loading or cannot be loaded, and nothing before that", () => {
        const button = <PayPalButton planId="p" merchantAccountId="m" activeTenant={null} onSuccess={vi.fn()} onError={vi.fn()} />;
        expect(inLanguage("es", button)).toBe("");
        paypal.state = { isPending: true };
        inLanguage("es", button);
        expect(screen.getByRole("button", { name: "Cargando PayPal..." })).toBeTruthy();
        paypal.state = { isRejected: true };
        expect(inLanguage("es", button)).toContain("No se pudo cargar PayPal");
    });
});
