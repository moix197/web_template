import { createContext, type ReactNode } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SideNav } from "../components/nav/SideNav";
import { SidebarProvider } from "../components/ui/sidebar";

vi.mock("next/link", () => ({ default: ({ children, ...props }: { children?: ReactNode }) => <a {...props}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), useParams: () => ({}), usePathname: () => "/" }));
vi.mock("@moix197/dashboard", () => ({ DashboardDataContext: createContext({ getAllItems: () => {} }) }));
vi.mock("@moix197/helpers", () => ({ prefetchDashboardData: () => {}, isTouchDevice: () => false }));

describe("SideNav action buttons", () => {
    it("have a name, for screen readers", () => {
        window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
        const actions = [{ href: "/settings", label: "Email accounts" }, { onClick: () => {} }];
        const { container } = render(
            <SidebarProvider>
                <SideNav navItems={[{ label: "Emails", categoryKey: "emails", actions }, { label: "Inbox", navParent: "emails" }]} />
            </SidebarProvider>,
        );
        expect(screen.getByRole("link", { name: "Email accounts" })).toBeTruthy();
        // A screen reader counts the entries of a list only when nothing stands between them and it.
        expect(container.querySelectorAll("ul > :not(li)")).toHaveLength(0);
        expect(screen.getAllByRole("button", { name: "Emails" }).at(-1)?.dataset.sidebar).toBe("menu-action");
    });

    it("take the text colour of the menu, not the page's: the menu is dark in light mode too", () => {
        window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
        const actions = [{ href: "/settings" }, { onClick: () => {} }];
        const { container } = render(
            <SidebarProvider>
                <SideNav navItems={[{ label: "Emails", categoryKey: "emails", actions }, { label: "Inbox", navParent: "emails" }]} />
            </SidebarProvider>,
        );
        expect(screen.getByText("Emails")).toBeTruthy();
        const buttons = [...container.querySelectorAll('[data-sidebar="menu-action"]')];
        expect(buttons).toHaveLength(actions.length);
        for (const button of buttons) {
            expect(button.className.split(/\s+/)).toEqual(
                expect.arrayContaining(["text-primary", "dark:text-secondary", "hover:text-primary", "dark:hover:text-secondary"]),
            );
        }
    });
});
