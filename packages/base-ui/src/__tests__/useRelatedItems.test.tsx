// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useRelatedItems } from "../hooks/useRelatedItems";
import type { PaletteDashboardContext } from "../types/navigation";

type Rows = Array<{ _id: string; title: string }>;

describe("useRelatedItems", () => {
    // Regression: an abandoned list request answers with no rows and emptied the palette.
    it("ignores the late answer of a load replaced by a newer one", async () => {
        const answers: Array<(rows: Rows) => void> = [];
        const getAllItems = vi.fn(() => new Promise<{ data: Rows }>((resolve) => answers.push((data) => resolve({ data }))));
        const makeContext = () => ({ config: { projects: {} }, getAllItems }) as unknown as PaletteDashboardContext;
        const item = { _id: "p1" };
        const { result, rerender } = renderHook(({ context }) => useRelatedItems("projects", item, "acme", context), {
            initialProps: { context: makeContext() },
        });
        rerender({ context: makeContext() });

        await act(async () => answers[1]?.([{ _id: "p2", title: "Sibling" }]));
        await act(async () => answers[0]?.([]));
        expect(result.current.items.map(({ title }) => title)).toEqual(["Sibling"]);
        expect(result.current.isLoading).toBe(false);
    });
});
