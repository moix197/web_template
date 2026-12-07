// @vitest-environment jsdom
// Same-origin page URL so the redirect below is a hash-only navigation, which
// jsdom implements; the resulting window.location.href proves the target.
// @vitest-environment-options {"url": "https://www.mercadopago.com.ar/checkout"}
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import React, { StrictMode } from "react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@moix197/base-ui", () => ({
    SolidButton: ({ children }: { children: React.ReactNode }) =>
        React.createElement("span", null, children),
}));

import { MP_PENDING_APPROVAL_KEY } from "@moix197/helpers";
import PaymentSuccessPage from "@/app/payments/success/page";

beforeEach(() => {
    sessionStorage.clear();
    // jsdom reports "navigation not implemented" when the page redirects.
    vi.spyOn(console, "error").mockImplementation(() => {});
});

function seed(entry: unknown) {
    sessionStorage.setItem(
        MP_PENDING_APPROVAL_KEY,
        typeof entry === "string" ? entry : JSON.stringify(entry),
    );
}

describe("PaymentSuccessPage", () => {
    it("shows success when there is no pending approval entry", () => {
        render(React.createElement(PaymentSuccessPage));
        expect(screen.getByText("Payment successful")).toBeTruthy();
    });

    it("shows success for a stale entry and clears the key", () => {
        seed({ url: "https://www.mercadopago.com/x", ts: 0 });
        render(React.createElement(PaymentSuccessPage));
        expect(screen.getByText("Payment successful")).toBeTruthy();
        expect(sessionStorage.getItem(MP_PENDING_APPROVAL_KEY)).toBeNull();
    });

    it("shows the invalid fallback for unparseable values and clears the key", () => {
        seed("not-json");
        render(React.createElement(PaymentSuccessPage));
        expect(screen.getByText("Payment processed")).toBeTruthy();
        expect(sessionStorage.getItem(MP_PENDING_APPROVAL_KEY)).toBeNull();
    });

    it("rejects a non-allowlisted host without redirecting", () => {
        seed({ url: "https://evilmercadopago.com/x", ts: Date.now() });
        render(React.createElement(PaymentSuccessPage));
        expect(screen.getByText("Payment processed")).toBeTruthy();
        expect(screen.queryByText(/Redirecting/)).toBeNull();
    });

    it("redirects for a fresh entry on an allowed host and clears the key", () => {
        seed({ url: "https://www.mercadopago.com.ar/x", ts: Date.now() });
        render(React.createElement(PaymentSuccessPage));
        expect(
            screen.getByText("Redirecting to subscription approval..."),
        ).toBeTruthy();
        expect(sessionStorage.getItem(MP_PENDING_APPROVAL_KEY)).toBeNull();
    });

    it("redirects to the stored approval URL", () => {
        const target = "https://www.mercadopago.com.ar/checkout#approve-1";
        seed({ url: target, ts: Date.now() });
        render(React.createElement(PaymentSuccessPage));
        expect(window.location.href).toBe(target);
    });

    it("still redirects under StrictMode's double render and effect", () => {
        const target = "https://www.mercadopago.com.ar/checkout#approve-2";
        seed({ url: target, ts: Date.now() });
        render(
            React.createElement(
                StrictMode,
                null,
                React.createElement(PaymentSuccessPage),
            ),
        );
        expect(
            screen.getByText("Redirecting to subscription approval..."),
        ).toBeTruthy();
        expect(window.location.href).toBe(target);
        expect(sessionStorage.getItem(MP_PENDING_APPROVAL_KEY)).toBeNull();
    });
});
