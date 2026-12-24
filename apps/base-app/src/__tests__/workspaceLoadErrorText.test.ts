import { describe, expect, it } from "vitest";
import { workspaceLoadErrorText } from "@/components/dashboard/workspaceLoadErrorText";

describe("workspaceLoadErrorText", () => {
    it("shows why the workspace does not open instead of the permission error that follows from it", () => {
        expect(workspaceLoadErrorText({ status: "error", message: "not available" }, "no permission")).toBe("not available");
    });

    it.each([undefined, { status: "loading" } as const, { status: "success", data: null } as const])(
        "keeps the membership error when the config did not fail (%o)",
        (configState) => {
            expect(workspaceLoadErrorText(configState, "no permission")).toBe("no permission");
        },
    );
});
