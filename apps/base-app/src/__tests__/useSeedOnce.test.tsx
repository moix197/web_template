// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { useSeedOnce } from "@/components/dashboard/useSeedOnce";
import type { DashboardPageSeed } from "@/lib/dashboardSeed";

const makeSeed = (id: string): DashboardPageSeed => ({
    id,
    userId: "u1",
    session: { user: { id: "u1" }, expires: "" } as DashboardPageSeed["session"],
});

describe("useSeedOnce", () => {
    it("gives the seed for as long as the dashboard stays open", () => {
        const { result, rerender } = renderHook(() => useSeedOnce(makeSeed("a")));
        rerender();
        expect(result.current?.id).toBe("a");
    });

    it("does not give the same seed again when the dashboard is shown later from memory", () => {
        renderHook(() => useSeedOnce(makeSeed("b"))).unmount();
        expect(renderHook(() => useSeedOnce(makeSeed("b"))).result.current).toBeNull();
        expect(renderHook(() => useSeedOnce(makeSeed("c"))).result.current?.id).toBe("c");
    });
});
