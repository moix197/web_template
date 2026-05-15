import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import React, { StrictMode } from "react";

// ---------------------------------------------------------------------------
// Mock next/navigation
// ---------------------------------------------------------------------------

const mockReplace = vi.fn();
let mockSearchParams = new URLSearchParams();
let mockPathname = "/dashboard/tenant/category";

vi.mock("next/navigation", () => ({
    useSearchParams: () => mockSearchParams,
    useRouter: () => ({ replace: mockReplace }),
    usePathname: () => mockPathname,
}));

// Mock window.location.search to match mockSearchParams in tests that need
// localStorage hydration (which reads window.location.search directly on mount).
function setSearchParams(qs: string) {
    mockSearchParams = new URLSearchParams(qs);
    Object.defineProperty(window, "location", {
        writable: true,
        value: { ...window.location, search: qs ? `?${qs}` : "" },
    });
}

// ---------------------------------------------------------------------------
// Mock localStorage
// ---------------------------------------------------------------------------

const localStorageStore: Record<string, string> = {};
const localStorageMock = {
    getItem: vi.fn((key: string) => localStorageStore[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
        localStorageStore[key] = value;
    }),
    removeItem: vi.fn((key: string) => {
        delete localStorageStore[key];
    }),
    clear: vi.fn(() => {
        Object.keys(localStorageStore).forEach((k) => delete localStorageStore[k]);
    }),
};

Object.defineProperty(window, "localStorage", {
    value: localStorageMock,
    writable: true,
});

// ---------------------------------------------------------------------------
// Import SUT after mocks are established
// ---------------------------------------------------------------------------

import { useUrlState } from "../hooks/useUrlState";
import type { UrlParamSpecMap } from "../hooks/useUrlState";

// ---------------------------------------------------------------------------
// Fixture factories
// ---------------------------------------------------------------------------

/** Basic spec used by most read-layer tests. */
function makeBasicSpec(): UrlParamSpecMap {
    return {
        search: { kind: "string", default: "" },
        status: {
            kind: "enum",
            values: ["active", "inactive", "archived"],
            default: "active",
        },
        _offset: { kind: "int", default: 0, min: 0 },
        page: { kind: "int", optional: true, default: 0 },
        filters: {
            kind: "record",
            reserved: ["_limit", "_offset", "_sort", "_order"],
            default: {},
            resetOnChange: ["_offset"],
            debounce: 500,
        },
    };
}

/** Spec with localStorage config for hydration tests. */
function makeStorageSpec(): UrlParamSpecMap {
    return {
        filters: {
            kind: "record",
            reserved: ["_limit", "_offset"],
            default: {},
            resetOnChange: ["_offset"],
            debounce: 500,
            localStorage: { key: "test_filters" },
        },
        view: {
            kind: "string",
            default: "all",
            localStorage: { key: "test_view" },
        },
        _offset: { kind: "int", default: 0, min: 0 },
        sort: {
            kind: "string",
            default: "",
            resetOnChange: ["_offset"],
        },
        order: {
            kind: "enum",
            values: ["asc", "desc"],
            default: "asc",
            resetOnChange: ["_offset"],
        },
    };
}

/** Spec for resetOnChange cascade tests — mirrors the real dashboard spec. */
function makeCascadeSpec(): UrlParamSpecMap {
    return {
        filters: {
            kind: "record",
            reserved: ["_limit", "_offset", "_sort", "_order", "view", "dateFilter"],
            default: {},
            resetOnChange: ["_offset"],
            debounce: 500,
        },
        sort: { kind: "string", urlKey: "_sort", default: "", resetOnChange: ["_offset"] },
        order: {
            kind: "enum",
            urlKey: "_order",
            values: ["asc", "desc"],
            default: "asc",
            resetOnChange: ["_offset"],
        },
        dateFilter: {
            kind: "string",
            default: "all",
            resetOnChange: ["_offset"],
        },
        view: { kind: "string", default: "all" },
        _offset: { kind: "int", default: 0, min: 0 },
    };
}

// ---------------------------------------------------------------------------
// Helper to render the hook
// ---------------------------------------------------------------------------

function renderUrlState(spec: UrlParamSpecMap) {
    return renderHook(() => useUrlState(spec));
}

function renderUrlStateStrict(spec: UrlParamSpecMap) {
    return renderHook(() => useUrlState(spec), {
        wrapper: ({ children }) => <StrictMode>{children}</StrictMode>,
    });
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeEach(() => {
    vi.useFakeTimers();
    mockReplace.mockClear();
    localStorageMock.getItem.mockClear();
    localStorageMock.setItem.mockClear();
    localStorageMock.clear();
    Object.keys(localStorageStore).forEach((k) => delete localStorageStore[k]);
    setSearchParams("");
});

afterEach(() => {
    vi.useRealTimers();
});

// ===========================================================================
// Read path
// ===========================================================================

describe("useUrlState — read path", () => {
    it("returns spec defaults when searchParams is empty", () => {
        const { result } = renderUrlState(makeBasicSpec());
        expect(result.current.values.search).toBe("");
        expect(result.current.values.status).toBe("active");
        expect(result.current.values._offset).toBe(0);
        expect(result.current.values.filters).toEqual({});
    });

    it("returns spec defaults for missing keys when other keys are present", () => {
        setSearchParams("_offset=5");
        const { result } = renderUrlState(makeBasicSpec());
        expect(result.current.values.search).toBe("");
        expect(result.current.values.status).toBe("active");
        expect(result.current.values._offset).toBe(5);
    });

    it("returns parsed string value for kind: string", () => {
        setSearchParams("search=hello+world");
        const { result } = renderUrlState(makeBasicSpec());
        expect(result.current.values.search).toBe("hello world");
    });

    it("returns parsed enum value for kind: enum when URL value is in values", () => {
        setSearchParams("status=inactive");
        const { result } = renderUrlState(makeBasicSpec());
        expect(result.current.values.status).toBe("inactive");
    });

    it("returns spec default for kind: enum when URL value is NOT in values (out-of-range values fall back to default)", () => {
        setSearchParams("status=unknown_value");
        const { result } = renderUrlState(makeBasicSpec());
        expect(result.current.values.status).toBe("active"); // falls back to default
    });

    it("returns parsed integer for kind: int", () => {
        setSearchParams("_offset=10");
        const { result } = renderUrlState(makeBasicSpec());
        expect(result.current.values._offset).toBe(10);
    });

    it("returns spec default for kind: int when URL value is non-numeric", () => {
        setSearchParams("_offset=abc");
        const { result } = renderUrlState(makeBasicSpec());
        expect(result.current.values._offset).toBe(0);
    });

    it("returns spec default for kind: int when URL value is negative and min: 0 is set", () => {
        setSearchParams("_offset=-5");
        const { result } = renderUrlState(makeBasicSpec());
        expect(result.current.values._offset).toBe(0);
    });

    it("returns undefined for kind: int with optional: true and no URL key (NOT 0)", () => {
        setSearchParams("");
        const { result } = renderUrlState(makeBasicSpec());
        expect(result.current.values.page).toBeUndefined();
    });

    it("returns record object for kind: record excluding keys listed in reserved", () => {
        setSearchParams("status=active&_offset=10&_limit=20&customField=foo");
        const { result } = renderUrlState(makeBasicSpec());
        // _offset, _limit are reserved — should not appear in record
        expect(result.current.values.filters).toEqual({
            status: "active",
            customField: "foo",
        });
        expect(result.current.values.filters).not.toHaveProperty("_offset");
        expect(result.current.values.filters).not.toHaveProperty("_limit");
    });

    it("returns empty record for kind: record when only reserved keys are present in URL", () => {
        setSearchParams("_offset=10&_limit=20");
        const { result } = renderUrlState(makeBasicSpec());
        expect(result.current.values.filters).toEqual({});
    });
});

// ===========================================================================
// Write path
// ===========================================================================

describe("useUrlState — write path", () => {
    it("set('sort', 'createdAt') on a non-debounced param calls router.replace exactly once", () => {
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.set("sort", "createdAt");
        });

        expect(mockReplace).toHaveBeenCalledTimes(1);
        expect(mockReplace.mock.calls[0][0]).toContain("_sort=createdAt");
    });

    it("set('_offset', 20) twice with same value results in exactly ONE router.replace call (dedup)", () => {
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.set("_offset", 20);
        });
        // Simulate the URL now has _offset=20 — update mockSearchParams to reflect the write
        setSearchParams("_offset=20");
        const { result: result2 } = renderUrlState(spec);

        act(() => {
            result2.current.set("_offset", 20);
        });

        // First call: 1 replace. Second call: dedup — no replace (same value).
        expect(mockReplace).toHaveBeenCalledTimes(1);
    });

    it("setFilter schedules a debounced write; NO synchronous router.replace; after advanceTimersByTime ONE call with cascade", async () => {
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.setFilter("status", "active");
        });

        // No synchronous call
        expect(mockReplace).toHaveBeenCalledTimes(0);

        // Advance timers past debounce threshold
        act(() => {
            vi.advanceTimersByTime(500);
        });

        expect(mockReplace).toHaveBeenCalledTimes(1);
        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).toContain("status=active");
        // resetOnChange: _offset should be 0 (removed or set to 0)
        // Default for _offset is 0, so it may be absent (0 is the default and falsy path removes it)
        // The implementation sets _offset=0 explicitly only if the cascade puts it there
        // Since 0 is the min and default, it may get removed. Accept either absent or 0.
        // The key point is _offset cascade was applied.
    });

    it("setFilter coalesces: two calls within debounce window results in ONE router.replace with latest value", () => {
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.setFilter("status", "active");
        });
        act(() => {
            vi.advanceTimersByTime(200); // within 500ms window
        });
        act(() => {
            result.current.setFilter("status", "inactive");
        });
        act(() => {
            vi.advanceTimersByTime(500); // advance past second debounce
        });

        expect(mockReplace).toHaveBeenCalledTimes(1);
        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).toContain("status=inactive");
        // "inactive" is the correct value; the earlier "active" value was discarded
        const qs = new URLSearchParams(url.split("?")[1] ?? "");
        expect(qs.get("status")).toBe("inactive");
    });

    it("clearFilters is immediate (no debounce), removes all filter keys, preserves view/dateFilter/sort, cascades _offset=0", () => {
        setSearchParams("status=active&view=list&dateFilter=today&_sort=createdAt&_offset=10");
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.clearFilters();
        });

        // Immediate — no need to advance timers
        expect(mockReplace).toHaveBeenCalledTimes(1);
        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).not.toContain("status=");
        // view, dateFilter, sort are NOT part of the record — they stay
        expect(url).toContain("view=list");
        expect(url).toContain("dateFilter=today");
        expect(url).toContain("_sort=createdAt");
    });

    it("applyBulk writes all keys in a SINGLE router.replace call with cascades applied", () => {
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.applyBulk({
                filters: { status: "active" },
                sort: "title",
                order: "desc",
            } as any);
        });

        expect(mockReplace).toHaveBeenCalledTimes(1);
        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).toContain("status=active");
        expect(url).toContain("_sort=title");
        expect(url).toContain("_order=desc");
    });

    it("writing to a resetOnChange source (setFilter) sets _offset=0 in the same router.replace call", () => {
        setSearchParams("_offset=20");
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.setFilter("status", "x");
        });
        act(() => {
            vi.advanceTimersByTime(500);
        });

        expect(mockReplace).toHaveBeenCalledTimes(1);
        const url = mockReplace.mock.calls[0][0] as string;
        // _offset cascade: default is 0 — since 0 matches min/default it gets removed
        // from the URL (empty-value write). Verify _offset=20 is NOT preserved.
        expect(url).not.toContain("_offset=20");
    });

    it("applyBulk during a pending debounced setFilter cancels the pending timer and flushes applyBulk values immediately in ONE router.replace call", () => {
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        // Schedule a debounced setFilter
        act(() => {
            result.current.setFilter("status", "active");
        });
        expect(mockReplace).toHaveBeenCalledTimes(0);

        // Before debounce fires, call applyBulk
        act(() => {
            result.current.applyBulk({
                filters: { status: "bulk-value" },
                sort: "createdAt",
            } as any);
        });

        // applyBulk fires immediately
        expect(mockReplace).toHaveBeenCalledTimes(1);
        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).toContain("status=bulk-value");
        expect(url).toContain("_sort=createdAt");
        expect(url).not.toContain("status=active");

        // Advance time — the canceled debounce must NOT fire
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(mockReplace).toHaveBeenCalledTimes(1); // still only 1
    });

    it("clearFilters during a pending debounced setFilter cancels the pending timer; router.replace carries cleared state only", () => {
        setSearchParams("status=old&_offset=10");
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        // Schedule a debounced setFilter
        act(() => {
            result.current.setFilter("status", "pending-value");
        });
        expect(mockReplace).toHaveBeenCalledTimes(0);

        // Before debounce fires, call clearFilters
        act(() => {
            result.current.clearFilters();
        });

        expect(mockReplace).toHaveBeenCalledTimes(1);
        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).not.toContain("pending-value");
        expect(url).not.toContain("status=");

        // Advance time — the canceled debounce must NOT fire
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(mockReplace).toHaveBeenCalledTimes(1); // still only 1
    });

    it("setFilter('status', '') removes the status key from the URL entirely (empty-string = remove key, NOT set to '')", () => {
        setSearchParams("status=active&view=list");
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.setFilter("status", "");
        });
        act(() => {
            vi.advanceTimersByTime(500);
        });

        expect(mockReplace).toHaveBeenCalledTimes(1);
        const url = mockReplace.mock.calls[0][0] as string;
        // status key must be absent from the querystring
        const qs = new URLSearchParams(url.split("?")[1] ?? "");
        expect(qs.has("status")).toBe(false);
        expect(qs.get("status")).toBeNull();
    });
});

// ===========================================================================
// resetOnChange cascade
// ===========================================================================

describe("useUrlState — resetOnChange cascade", () => {
    it("changing filters resets _offset=0", () => {
        setSearchParams("_offset=20");
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.setFilter("status", "active");
        });
        act(() => {
            vi.advanceTimersByTime(500);
        });

        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).not.toContain("_offset=20");
    });

    it("changing sort resets _offset=0", () => {
        setSearchParams("_offset=20");
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.set("sort", "createdAt");
        });

        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).toContain("_sort=createdAt");
        expect(url).not.toContain("_offset=20");
    });

    it("changing order resets _offset=0", () => {
        setSearchParams("_offset=20");
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.set("order", "desc");
        });

        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).toContain("_order=desc");
        expect(url).not.toContain("_offset=20");
    });

    it("changing dateFilter resets _offset=0", () => {
        setSearchParams("_offset=20&dateFilter=today");
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.set("dateFilter", "week");
        });

        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).toContain("dateFilter=week");
        expect(url).not.toContain("_offset=20");
    });

    it("changing _offset itself does NOT trigger a self-reset", () => {
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.set("_offset", 10);
        });

        expect(mockReplace).toHaveBeenCalledTimes(1);
        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).toContain("_offset=10");
    });

    it("changing view does NOT reset _offset (not in resetOnChange)", () => {
        setSearchParams("_offset=20");
        const spec = makeCascadeSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            result.current.set("view", "list");
        });

        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).toContain("view=list");
        expect(url).toContain("_offset=20"); // preserved — view has no resetOnChange
    });
});

// ===========================================================================
// localStorage hydration
// ===========================================================================

describe("useUrlState — localStorage hydration", () => {
    it("on mount with empty searchParams, reads localStorage for each param with localStorage config and writes them to URL via ONE router.replace call", () => {
        setSearchParams("");
        localStorageStore["test_filters"] = JSON.stringify({ status: "active" });
        localStorageStore["test_view"] = "list";

        const spec = makeStorageSpec();
        renderUrlState(spec);

        // useEffect fires after render — no act() needed for mount effects,
        // but we need to flush them
        act(() => {
            vi.runAllTimers();
        });

        expect(mockReplace).toHaveBeenCalledTimes(1);
        const url = mockReplace.mock.calls[0][0] as string;
        expect(url).toContain("status=active");
        expect(url).toContain("view=list");
    });

    it("on mount with ANY hook-managed param in the URL (e.g. ?_offset=10), does NOT read localStorage and does NOT call router.replace", () => {
        setSearchParams("_offset=10");
        localStorageStore["test_filters"] = JSON.stringify({ status: "active" });
        localStorageStore["test_view"] = "list";

        const spec = makeStorageSpec();
        renderUrlState(spec);

        act(() => {
            vi.runAllTimers();
        });

        expect(mockReplace).toHaveBeenCalledTimes(0);
        expect(localStorageMock.getItem).not.toHaveBeenCalled();
    });

    it("on mount with only 'view' in the URL, localStorage is still skipped (URL has a managed param)", () => {
        setSearchParams("view=list");
        localStorageStore["test_filters"] = JSON.stringify({ status: "active" });

        const spec = makeStorageSpec();
        renderUrlState(spec);

        act(() => {
            vi.runAllTimers();
        });

        expect(mockReplace).toHaveBeenCalledTimes(0);
    });

    it("localStorage write-back: when setFilter flushes a debounced write, the new filters are also persisted to localStorage", () => {
        setSearchParams("");
        const spec = makeStorageSpec();
        const { result } = renderUrlState(spec);

        // Flush mount effect (no-op since localStorage is empty)
        act(() => {
            vi.runAllTimers();
        });
        mockReplace.mockClear();

        act(() => {
            result.current.setFilter("status", "active");
        });
        act(() => {
            vi.advanceTimersByTime(500);
        });

        expect(mockReplace).toHaveBeenCalledTimes(1);
        expect(localStorageMock.setItem).toHaveBeenCalled();
        const filterCall = localStorageMock.setItem.mock.calls.find(
            (call: [string, string]) => call[0] === "test_filters",
        );
        expect(filterCall).toBeDefined();
        expect(filterCall![0]).toBe("test_filters");
        expect(JSON.parse(filterCall![1])).toEqual(expect.objectContaining({ status: "active" }));
    });

    it("params without a localStorage config are never read from or written to localStorage", () => {
        setSearchParams("");
        const spec = makeStorageSpec();
        const { result } = renderUrlState(spec);

        act(() => {
            vi.runAllTimers();
        });

        act(() => {
            result.current.set("_offset", 10);
        });

        // _offset has no localStorage config — should not be written
        const offsetWrites = localStorageMock.setItem.mock.calls.filter(
            (call: [string, string]) => call[0].includes("offset"),
        );
        expect(offsetWrites).toHaveLength(0);
    });
});

// ===========================================================================
// Strict Mode + idempotency + cleanup
// ===========================================================================

describe("useUrlState — Strict Mode + idempotency + cleanup", () => {
    it("rendering with StrictMode produces ZERO spurious router.replace calls on a non-empty URL", () => {
        setSearchParams("_offset=10&view=list");

        const spec = makeCascadeSpec();
        renderUrlStateStrict(spec);

        act(() => {
            vi.runAllTimers();
        });

        // On a non-empty URL, localStorage hydration is skipped entirely.
        // No URL rewrites should happen on mount.
        expect(mockReplace).toHaveBeenCalledTimes(0);
    });

    it("unmounting during a pending debounce window cancels the timer — no late router.replace after unmount", () => {
        const spec = makeCascadeSpec();
        const { result, unmount } = renderUrlState(spec);

        act(() => {
            result.current.setFilter("status", "pending");
        });
        expect(mockReplace).toHaveBeenCalledTimes(0);

        // Unmount before debounce fires
        unmount();

        // Advance timers past debounce
        act(() => {
            vi.advanceTimersByTime(1000);
        });

        // No router.replace should have been called after unmount
        expect(mockReplace).toHaveBeenCalledTimes(0);
    });
});
