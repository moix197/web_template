// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn() }),
}));
// The base-ui barrel pulls host-app modules; the real toaster is what matters here.
vi.mock("@moix197/base-ui", async () => {
    const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
    const SolidButton = ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => (
        <button onClick={onClick}>{children}</button>
    );
    return {
        ...(await import("@moix197/base-ui/src/components/ui/sonner")),
        Card: Box, CardHeader: Box, CardTitle: Box, CardDescription: Box, CardContent: Box, SolidButton,
    };
});
vi.mock("@/components/auth/PwaOAuthButton", () => ({ PwaOAuthButton: () => null }));
vi.mock("@moix197/forms/src/components/InputText", () => ({
    default: ({ setValue }: { setValue: (value: string) => void }) => (
        <input aria-label="email" onChange={(event) => setValue(event.target.value)} />
    ),
}));

import LoginPage from "@/app/login/page";

beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ message: "Too many requests" }, { status: 429 })));
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

it("tells the visitor why the sign-in link was not sent", async () => {
    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText("email"), { target: { value: "a@example.com" } });
    fireEvent.click(screen.getByRole("button"));
    expect(await screen.findByText("Too many requests")).toBeTruthy();
});
