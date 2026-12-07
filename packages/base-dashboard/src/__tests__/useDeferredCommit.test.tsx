import { describe, it, expect, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";

// useDeferredCommit only imports from React — no navigation or base-ui mocks needed.
import { useDeferredCommit } from "../hooks/useDeferredCommit";

// ---------------------------------------------------------------------------
// Fixture factories
// ---------------------------------------------------------------------------

function makeFilters(overrides?: Record<string, unknown>): Record<string, unknown> {
    return { status: "active", search: "", ...overrides };
}

// ---------------------------------------------------------------------------
// Tests
//
// NOTE: The externalValue passed to useDeferredCommit must be a stable
// reference (not re-created on every render) to avoid triggering the
// useEffect([externalValue]) on every re-render.  Always capture the value
// outside the renderHook callback, mirroring production usage where
// `filters` is derived from `useMemo` inside `useUrlState` and is therefore
// referentially stable when the URL params have not changed.
// ---------------------------------------------------------------------------

describe("useDeferredCommit", () => {
    // -------------------------------------------------------------------------
    // Initialization
    // -------------------------------------------------------------------------

    describe("initialization", () => {
        it("draft equals externalValue on first render", () => {
            const initial = makeFilters();
            const onCommit = vi.fn();
            const { result } = renderHook(() =>
                useDeferredCommit(initial, onCommit),
            );
            expect(result.current.draft).toEqual(initial);
        });

        it("draft references the same object as externalValue on first render (pass-by-reference; callers should spread when updating)", () => {
            // The hook stores the initial value directly via useState — no clone.
            // Callers must spread when building a new draft value:
            //   setDraft({ ...draft, key: newValue })
            const initial = makeFilters();
            const onCommit = vi.fn();
            const { result } = renderHook(() =>
                useDeferredCommit(initial, onCommit),
            );
            expect(result.current.draft).toBe(initial);
        });
    });

    // -------------------------------------------------------------------------
    // setDraft
    // -------------------------------------------------------------------------

    describe("setDraft", () => {
        it("setDraft(newValue) updates draft to newValue on next render", () => {
            const initial = makeFilters();
            const onCommit = vi.fn();
            const { result } = renderHook(() =>
                useDeferredCommit(initial, onCommit),
            );

            const updated = makeFilters({ status: "inactive" });
            act(() => {
                result.current.setDraft(updated);
            });

            expect(result.current.draft).toEqual(updated);
        });

        it("setDraft does NOT call onCommit", () => {
            const initial = makeFilters();
            const onCommit = vi.fn();
            const { result } = renderHook(() =>
                useDeferredCommit(initial, onCommit),
            );

            act(() => {
                result.current.setDraft(makeFilters({ status: "archived" }));
            });

            expect(onCommit).not.toHaveBeenCalled();
        });
    });

    // -------------------------------------------------------------------------
    // External value sync
    // -------------------------------------------------------------------------

    describe("external value sync", () => {
        it("changing externalValue via rerender updates draft to the new value", () => {
            const onCommit = vi.fn();
            const { result, rerender } = renderHook(
                ({ ext }: { ext: Record<string, unknown> }) =>
                    useDeferredCommit(ext, onCommit),
                { initialProps: { ext: makeFilters({ status: "active" }) } },
            );

            const newExternal = makeFilters({ status: "cleared" });
            rerender({ ext: newExternal });

            expect(result.current.draft).toEqual(newExternal);
        });

        it("after setDraft(localOnly), a subsequent externalValue rerender overwrites draft (external wins)", () => {
            const onCommit = vi.fn();
            const { result, rerender } = renderHook(
                ({ ext }: { ext: Record<string, unknown> }) =>
                    useDeferredCommit(ext, onCommit),
                { initialProps: { ext: makeFilters({ status: "active" }) } },
            );

            // User types something locally without committing.
            act(() => {
                result.current.setDraft(makeFilters({ status: "user-typed" }));
            });
            expect(result.current.draft).toEqual(
                expect.objectContaining({ status: "user-typed" }),
            );

            // External value changes (e.g. preset load or clearFilters).
            const externalReset = makeFilters({ status: "reset-by-parent" });
            rerender({ ext: externalReset });

            // External value wins — local draft is discarded.
            expect(result.current.draft).toEqual(externalReset);
        });
    });

    // -------------------------------------------------------------------------
    // commit
    // -------------------------------------------------------------------------

    describe("commit", () => {
        it("commit() calls onCommit once with the current draft value", () => {
            const onCommit = vi.fn();
            const initial = makeFilters({ status: "pending" });
            const { result } = renderHook(() =>
                useDeferredCommit(initial, onCommit),
            );

            act(() => {
                result.current.commit();
            });

            expect(onCommit).toHaveBeenCalledTimes(1);
            expect(onCommit).toHaveBeenCalledWith(initial);
        });

        it("commit() does NOT mutate draft", () => {
            const onCommit = vi.fn();
            const initial = makeFilters();
            const { result } = renderHook(() =>
                useDeferredCommit(initial, onCommit),
            );

            const draftBefore = result.current.draft;
            act(() => {
                result.current.commit();
            });

            expect(result.current.draft).toBe(draftBefore);
        });

        it("commit() after multiple setDraft calls passes the LATEST draft to onCommit", () => {
            const initial = makeFilters();
            const onCommit = vi.fn();
            const { result } = renderHook(() =>
                useDeferredCommit(initial, onCommit),
            );

            act(() => {
                result.current.setDraft(makeFilters({ status: "step1" }));
            });
            act(() => {
                result.current.setDraft(makeFilters({ status: "step2" }));
            });
            act(() => {
                result.current.setDraft(makeFilters({ status: "step3" }));
            });
            act(() => {
                result.current.commit();
            });

            expect(onCommit).toHaveBeenCalledTimes(1);
            expect(onCommit).toHaveBeenCalledWith(
                expect.objectContaining({ status: "step3" }),
            );
        });
    });

    // -------------------------------------------------------------------------
    // Strict Mode + cleanup
    // -------------------------------------------------------------------------

    describe("Strict Mode + cleanup", () => {
        it("rendering inside <StrictMode> does not produce spurious onCommit calls on mount", () => {
            const onCommit = vi.fn();
            const initial = makeFilters();

            renderHook(
                () => useDeferredCommit(initial, onCommit),
                { wrapper: StrictMode },
            );

            // No interaction — no commit should have been called.
            expect(onCommit).not.toHaveBeenCalled();
        });
    });
});
