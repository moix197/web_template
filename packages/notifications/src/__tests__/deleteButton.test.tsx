// @vitest-environment jsdom
import type { MouseEventHandler, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
// The base-ui barrel pulls host-app modules.
vi.mock("@moix197/base-ui", () => {
    const Plain = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
    const CloseButton = ({ label, onClick }: { label: string; onClick: MouseEventHandler }) => <span role="button" aria-label={label} onClick={onClick} />;
    return { CloseButton, SolidButton: Plain, Badge: Plain, Avatar: Plain, Separator: Plain, ScrollArea: Plain, Toaster: Plain };
});

import { NotificationDropdown } from "../components/NotificationDropdown";
import NotificationContainer from "../providers/NotificationContextProvider";

const notification = {
    _id: "n1", tenantId: "t1", title: "Access granted", message: "You can open it", type: "info" as const, priority: "normal" as const, read: false, createdAt: new Date().toISOString(),
};

afterEach(cleanup);

describe("the delete button of a notification", () => {
    it.each([[undefined, 1], [true, 1], [false, 0]])("with canDelete %s is shown %i times", (canDelete, times) => {
        render(
            <NotificationContainer>
                <NotificationDropdown notifications={[notification]} activeTenantId="t1" canDelete={canDelete} />
            </NotificationContainer>,
        );
        expect(screen.getByText("Access granted")).toBeTruthy();
        expect(screen.queryAllByLabelText("Delete notification: Access granted")).toHaveLength(times);
    });
});
