import { describe, it, expect, vi } from "vitest";
import { buildUrlParamsFromStorage } from "../hooks/buildUrlParamsFromStorage";
import type { UrlParamSpecMap } from "../hooks/useUrlState";

// ---------------------------------------------------------------------------
// Fixture factories
// ---------------------------------------------------------------------------

/** Spec with a single string param backed by localStorage. */
function makeStringSpec(overrides: Partial<UrlParamSpecMap> = {}): UrlParamSpecMap {
    return {
        view: {
            kind: "string",
            default: "all",
            localStorage: { key: "test_view" },
        },
        ...overrides,
    };
}

/** Spec with a single int param backed by localStorage. */
function makeIntSpec(overrides: Partial<UrlParamSpecMap> = {}): UrlParamSpecMap {
    return {
        _offset: {
            kind: "int",
            default: 0,
            min: 0,
            localStorage: { key: "test_offset" },
        },
        ...overrides,
    };
}

/** Spec with a single enum param backed by localStorage. */
function makeEnumSpec(overrides: Partial<UrlParamSpecMap> = {}): UrlParamSpecMap {
    return {
        status: {
            kind: "enum",
            values: ["active", "inactive", "archived"],
            default: "active",
            localStorage: { key: "test_status" },
        },
        ...overrides,
    };
}

/** Spec with a record param backed by localStorage. */
function makeRecordSpec(overrides: Partial<UrlParamSpecMap> = {}): UrlParamSpecMap {
    return {
        filters: {
            kind: "record",
            reserved: ["_limit", "_offset", "_sort", "_order"],
            localStorage: { key: "test_filters" },
        },
        ...overrides,
    };
}

/** Full spec mirroring page.tsx's split sort keys — the exact bug scenario. */
function makeSortSplitSpec(): UrlParamSpecMap {
    return {
        filters: {
            kind: "record",
            reserved: ["view", "dateFilter", "_sort", "_order", "_limit", "_offset"],
            localStorage: { key: "tenant_t1_category_filters_tasks" },
        },
        _sort: {
            kind: "string",
            default: "",
            localStorage: { key: "tenant_t1_category_sortField_tasks" },
        },
        _order: {
            kind: "enum",
            values: ["asc", "desc"],
            default: "asc",
            localStorage: { key: "tenant_t1_category_sortOrder_tasks" },
        },
        view: {
            kind: "string",
            default: "all",
            localStorage: { key: "tenant_t1_category_view_tasks" },
        },
    };
}

// ---------------------------------------------------------------------------
// Helper: build an accessor from a plain Record<string, string>
// ---------------------------------------------------------------------------

function makeAccessor(store: Record<string, string | null>) {
    return vi.fn((key: string) => store[key] ?? null);
}

// ===========================================================================
// Tests
// ===========================================================================

describe("buildUrlParamsFromStorage — empty storage", () => {
    it("returns empty URLSearchParams when storage returns null for all keys", () => {
        const accessor = makeAccessor({});
        const result = buildUrlParamsFromStorage(makeStringSpec(), accessor);
        expect(result.toString()).toBe("");
    });

    it("returns empty URLSearchParams when storage returns empty string for all keys", () => {
        const accessor = makeAccessor({ test_view: "" });
        const result = buildUrlParamsFromStorage(makeStringSpec(), accessor);
        expect(result.toString()).toBe("");
    });
});

describe("buildUrlParamsFromStorage — kind: string", () => {
    it("emits the stored value as the URL param", () => {
        const accessor = makeAccessor({ test_view: "list" });
        const result = buildUrlParamsFromStorage(makeStringSpec(), accessor);
        expect(result.get("view")).toBe("list");
    });

    it("uses urlKey when present instead of spec key", () => {
        const spec: UrlParamSpecMap = {
            sort: {
                kind: "string",
                urlKey: "_sort",
                default: "",
                localStorage: { key: "test_sort" },
            },
        };
        const accessor = makeAccessor({ test_sort: "createdAt" });
        const result = buildUrlParamsFromStorage(spec, accessor);
        expect(result.get("_sort")).toBe("createdAt");
        expect(result.has("sort")).toBe(false);
    });
});

describe("buildUrlParamsFromStorage — kind: int", () => {
    it("parses a valid integer and sets the URL param", () => {
        const accessor = makeAccessor({ test_offset: "20" });
        const result = buildUrlParamsFromStorage(makeIntSpec(), accessor);
        expect(result.get("_offset")).toBe("20");
    });

    it("skips (no param emitted) when stored value is non-numeric", () => {
        const accessor = makeAccessor({ test_offset: "abc" });
        const result = buildUrlParamsFromStorage(makeIntSpec(), accessor);
        expect(result.has("_offset")).toBe(false);
    });

    it("skips when stored value is NaN (e.g. empty after trim fails parseInt)", () => {
        const accessor = makeAccessor({ test_offset: "NaN" });
        const result = buildUrlParamsFromStorage(makeIntSpec(), accessor);
        expect(result.has("_offset")).toBe(false);
    });

    it("emits negative integers without clamping (clamping is the hook's job, not the helper's)", () => {
        // The helper faithfully emits what is stored; useUrlState's read layer
        // applies min-clamping when deriving values from the URL.
        const accessor = makeAccessor({ test_offset: "-5" });
        const result = buildUrlParamsFromStorage(makeIntSpec(), accessor);
        expect(result.get("_offset")).toBe("-5");
    });
});

describe("buildUrlParamsFromStorage — kind: enum", () => {
    it("emits a valid enum value as-is", () => {
        const accessor = makeAccessor({ test_status: "inactive" });
        const result = buildUrlParamsFromStorage(makeEnumSpec(), accessor);
        expect(result.get("status")).toBe("inactive");
    });

    it("emits a value outside the allowed enum list as-is (validation is the hook's read layer's job)", () => {
        // The helper is a raw storage→URL mapper; it does not enforce the enum whitelist.
        // useUrlState's read layer will reject the invalid value and return the default.
        const accessor = makeAccessor({ test_status: "unknown_value" });
        const result = buildUrlParamsFromStorage(makeEnumSpec(), accessor);
        expect(result.get("status")).toBe("unknown_value");
    });
});

describe("buildUrlParamsFromStorage — kind: record", () => {
    it("expands record entries as top-level URL params", () => {
        const accessor = makeAccessor({
            test_filters: JSON.stringify({ name: "Alice", project: "alpha" }),
        });
        const result = buildUrlParamsFromStorage(makeRecordSpec(), accessor);
        expect(result.get("name")).toBe("Alice");
        expect(result.get("project")).toBe("alpha");
    });

    it("excludes reserved keys from the emitted URL params", () => {
        const accessor = makeAccessor({
            test_filters: JSON.stringify({
                name: "Alice",
                _offset: "10",
                _sort: "createdAt",
            }),
        });
        const result = buildUrlParamsFromStorage(makeRecordSpec(), accessor);
        expect(result.get("name")).toBe("Alice");
        expect(result.has("_offset")).toBe(false);
        expect(result.has("_sort")).toBe(false);
    });

    it("excludes entries whose value is an empty string", () => {
        const accessor = makeAccessor({
            test_filters: JSON.stringify({ name: "Alice", project: "" }),
        });
        const result = buildUrlParamsFromStorage(makeRecordSpec(), accessor);
        expect(result.get("name")).toBe("Alice");
        expect(result.has("project")).toBe(false);
    });

    it("returns empty URLSearchParams when stored record is empty", () => {
        const accessor = makeAccessor({ test_filters: JSON.stringify({}) });
        const result = buildUrlParamsFromStorage(makeRecordSpec(), accessor);
        expect(result.toString()).toBe("");
    });

    it("skips the entire record entry when stored JSON is malformed", () => {
        // Assertion: malformed JSON is swallowed by the bare `catch {}` in
        // buildUrlParamsFromStorage (no console.error/warn) — the entry is
        // silently skipped. No behavior change in Phase 1; comment only.
        const accessor = makeAccessor({ test_filters: "{broken json" });
        const result = buildUrlParamsFromStorage(makeRecordSpec(), accessor);
        expect(result.toString()).toBe("");
    });
});

describe("buildUrlParamsFromStorage — localStorage config absent", () => {
    it("never calls the accessor for spec entries without a localStorage config", () => {
        const spec: UrlParamSpecMap = {
            view: {
                kind: "string",
                default: "all",
                // no localStorage config
            },
            filters: {
                kind: "record",
                localStorage: { key: "test_filters" },
            },
        };
        const accessor = makeAccessor({ test_filters: JSON.stringify({ status: "active" }) });
        buildUrlParamsFromStorage(spec, accessor);
        // accessor should only be called for "test_filters", never for view
        expect(accessor).toHaveBeenCalledTimes(1);
        expect(accessor).toHaveBeenCalledWith("test_filters");
    });

    it("emits nothing for a spec key without localStorage config, even if a matching key is in the store", () => {
        const spec: UrlParamSpecMap = {
            view: { kind: "string", default: "all" }, // no localStorage
        };
        const accessor = makeAccessor({ view: "list" }); // key happens to match spec key
        const result = buildUrlParamsFromStorage(spec, accessor);
        // No localStorage config → accessor must not be called → nothing emitted
        expect(result.toString()).toBe("");
    });
});

describe("buildUrlParamsFromStorage — JSON encoding contract (Phase 2)", () => {
    it("unwraps a JSON-encoded string to a raw URL param value (no surrounding quotes)", () => {
        const accessor = makeAccessor({ test_view: JSON.stringify("all") });
        // sanity: storage holds the quoted form '"all"'
        expect(accessor("test_view")).toBe('"all"');
        const result = buildUrlParamsFromStorage(makeStringSpec(), accessor);
        expect(result.get("view")).toBe("all");
        // no %22 / surrounding quotes in the serialized querystring
        expect(result.toString()).toBe("view=all");
    });

    it("unwraps a JSON-encoded enum value to a raw URL param value", () => {
        const accessor = makeAccessor({ test_status: JSON.stringify("active") });
        const result = buildUrlParamsFromStorage(makeEnumSpec(), accessor);
        expect(result.get("status")).toBe("active");
    });

    it("leaves a JSON-encoded int unchanged (parseInt handles both raw and JSON-int)", () => {
        const accessor = makeAccessor({ test_offset: JSON.stringify(5) });
        // JSON.stringify(5) === "5" — identical to raw, int branch untouched
        expect(accessor("test_offset")).toBe("5");
        const result = buildUrlParamsFromStorage(makeIntSpec(), accessor);
        expect(result.get("_offset")).toBe("5");
    });

    it("falls back to the raw string for legacy non-JSON values without error or console output", () => {
        const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        const accessor = makeAccessor({ test_view: "all" }); // legacy raw, not JSON
        const result = buildUrlParamsFromStorage(makeStringSpec(), accessor);
        expect(result.get("view")).toBe("all");
        expect(errorSpy).not.toHaveBeenCalled();
        expect(warnSpy).not.toHaveBeenCalled();
        errorSpy.mockRestore();
        warnSpy.mockRestore();
    });

    it("still expands a JSON-encoded record (record branch unchanged)", () => {
        const accessor = makeAccessor({
            test_filters: JSON.stringify({ name: "foo" }),
        });
        const result = buildUrlParamsFromStorage(makeRecordSpec(), accessor);
        expect(result.get("name")).toBe("foo");
    });

    it("round-trips a string kind byte-for-byte: stringify('all') → URL 'all'", () => {
        const stored = JSON.stringify("all");
        expect(stored).toBe('"all"');
        const accessor = makeAccessor({ test_view: stored });
        const result = buildUrlParamsFromStorage(makeStringSpec(), accessor);
        expect(result.get("view")).toBe("all");
        expect(result.get("view")).not.toBe('"all"');
    });

    it("skips the cleared-sentinel ('') so the key is absent — never emits '\"\"' as a value", () => {
        const accessor = makeAccessor({ test_view: "" });
        const result = buildUrlParamsFromStorage(makeStringSpec(), accessor);
        expect(result.has("view")).toBe(false);
        expect(result.get("view")).not.toBe('""');
    });

    it.each(['""', "null"])("emits nothing for a value saved as %s", (stored) => {
        const result = buildUrlParamsFromStorage(makeStringSpec(), makeAccessor({ test_view: stored }));
        expect(result.toString()).toBe("");
    });

    it("treats a null (absent) key as absent from URLSearchParams", () => {
        const accessor = makeAccessor({}); // getStorageValue returns null
        const result = buildUrlParamsFromStorage(makeStringSpec(), accessor);
        expect(result.has("view")).toBe(false);
    });
});

describe("buildUrlParamsFromStorage — split sort keys (regression scenario)", () => {
    it("reads separate sortField and sortOrder keys and emits both as _sort/_order", () => {
        const accessor = makeAccessor({
            "tenant_t1_category_sortField_tasks": "updatedAt",
            "tenant_t1_category_sortOrder_tasks": "desc",
        });
        const result = buildUrlParamsFromStorage(makeSortSplitSpec(), accessor);
        expect(result.get("_sort")).toBe("updatedAt");
        expect(result.get("_order")).toBe("desc");
    });

    it("emits sort and filters together when both are stored", () => {
        const accessor = makeAccessor({
            "tenant_t1_category_filters_tasks": JSON.stringify({ status: "active" }),
            "tenant_t1_category_sortField_tasks": "createdAt",
            "tenant_t1_category_sortOrder_tasks": "asc",
            "tenant_t1_category_view_tasks": "list",
        });
        const result = buildUrlParamsFromStorage(makeSortSplitSpec(), accessor);
        expect(result.get("status")).toBe("active");
        expect(result.get("_sort")).toBe("createdAt");
        expect(result.get("_order")).toBe("asc");
        expect(result.get("view")).toBe("list");
    });

    it("emits only the keys that are present in storage — missing keys produce no URL param", () => {
        // Only sortField stored; sortOrder and view absent
        const accessor = makeAccessor({
            "tenant_t1_category_sortField_tasks": "title",
        });
        const result = buildUrlParamsFromStorage(makeSortSplitSpec(), accessor);
        expect(result.get("_sort")).toBe("title");
        expect(result.has("_order")).toBe(false);
        expect(result.has("view")).toBe(false);
        expect(result.has("filters")).toBe(false);
    });
});
