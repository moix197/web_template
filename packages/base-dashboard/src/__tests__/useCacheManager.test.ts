import { describe, it, expect, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

// Mock @moix197/base-ui before the SUT is imported — the real barrel
// transitively imports @moix197/validation which isn't resolvable in vitest.
// We only depend on `mergeObjects` from this package.
vi.mock("@moix197/base-ui", () => ({
    mergeObjects: (target: Record<string, unknown>, source: Record<string, unknown>) => ({
        ...target,
        ...source,
    }),
}));

import { useCacheManager } from "../hooks/useCacheManager";
import type {
    DashboardCategoryEntry,
    DashboardItem,
} from "../types/dashboard.types";
import { makeClientConfig } from "./testConfigs";

const CATEGORIES: DashboardCategoryEntry[] = [
    { name: "tasks", config: makeClientConfig("tasks") },
    { name: "projects", config: makeClientConfig("projects") },
    { name: "users", config: makeClientConfig("users") },
];

function makeTask(id: string, overrides: Record<string, unknown> = {}): DashboardItem {
    return { _id: id, title: `task ${id}`, status: "active", ...overrides };
}

describe("useCacheManager", () => {
    describe("initialization", () => {
        it("seeds dataByCategory with all configured category names (null values)", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            expect(Object.keys(result.current.dataByCategory).sort()).toEqual([
                "projects",
                "tasks",
                "users",
            ]);
            expect(result.current.dataByCategory.tasks).toBeNull();
        });

        it("exposes a configObject keyed by category name", () => {
            const tasksConfig = makeClientConfig("tasks", {
                dataSource: { getAll: "/api/tasks" },
            });
            const { result } = renderHook(() =>
                useCacheManager(
                    [{ name: "tasks", config: tasksConfig }],
                    "t1",
                ),
            );
            expect(result.current.configObject.tasks).toEqual(tasksConfig);
        });
    });

    describe("setCategoryData", () => {
        it("updates dataByCategory and mirrors synchronously to the ref", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() => {
                result.current.setCategoryData("tasks", [makeTask("1")]);
            });
            expect(result.current.dataByCategory.tasks).toHaveLength(1);
            expect(result.current.dataByCategoryRef.current.tasks).toHaveLength(1);
        });

        it("skips update when value is identity-equal to current", () => {
            const arr = [makeTask("1")];
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() => result.current.setCategoryData("tasks", arr));
            const firstSnapshot = result.current.dataByCategory;
            act(() => result.current.setCategoryData("tasks", arr));
            expect(result.current.dataByCategory).toBe(firstSnapshot);
        });

        it("accepts a functional updater", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() => result.current.setCategoryData("tasks", [makeTask("1")]));
            act(() =>
                result.current.setCategoryData("tasks", (curr) => [
                    ...(curr ?? []),
                    makeTask("2"),
                ]),
            );
            expect(result.current.dataByCategory.tasks).toHaveLength(2);
        });
    });

    describe("system data", () => {
        it("setSystemCategoryData writes to systemDataByCategory", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() => result.current.setSystemCategoryData("plans", [{ id: 1 }]));
            expect(result.current.systemDataByCategory.plans).toEqual([{ id: 1 }]);
        });
    });

    describe("filtered cache primitives", () => {
        it("set / get / has round-trip", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const key = result.current.buildCacheKey("tasks", {
                status: "active",
            });
            act(() => result.current.setFilteredData(key, [makeTask("1")]));
            expect(result.current.hasFilteredData(key)).toBe(true);
            expect(result.current.getFilteredData(key)).toHaveLength(1);
        });

        it("buildCacheKey binds to the hook's activeTenantId", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "tenant-42"),
            );
            expect(
                result.current.buildCacheKey("tasks", { status: "active" }),
            ).toContain("tenant-42");
        });
    });

    describe("getCachedData", () => {
        it("returns main-cache array when filter is empty/null", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const data = [makeTask("1")];
            act(() => result.current.setCategoryData("tasks", data));
            expect(result.current.getCachedData("tasks")).toBe(data);
            expect(result.current.getCachedData("tasks", {})).toBe(data);
        });

        it("returns filtered-cache entry when filter is non-empty", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const key = result.current.buildCacheKey("tasks", {
                status: "active",
            });
            const data = [makeTask("a")];
            act(() => result.current.setFilteredData(key, data));
            expect(
                result.current.getCachedData("tasks", { status: "active" }),
            ).toBe(data);
        });

        it("returns null when main cache is empty", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            expect(result.current.getCachedData("tasks")).toBeNull();
        });
    });

    describe("updateFrontData", () => {
        it("merges item in main cache by _id", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() =>
                result.current.setCategoryData("tasks", [
                    makeTask("1", { status: "active" }),
                    makeTask("2", { status: "active" }),
                ]),
            );
            act(() =>
                result.current.updateFrontData(
                    "tasks",
                    "1",
                    { status: "done" },
                    false,
                ),
            );
            expect(result.current.dataByCategory.tasks?.[0]?.status).toBe("done");
            expect(result.current.dataByCategory.tasks?.[1]?.status).toBe("active");
        });

        it("changes a record that was read without its list", () => {
            const { result } = renderHook(() => useCacheManager(CATEGORIES, "t1"));
            act(() => result.current.putItems("tasks", [{ ...makeTask("1", { status: "active" }), seqId: 7 }]));
            act(() => result.current.updateFrontData("tasks", "1", { status: "done" }, false));
            expect(result.current.getItem("tasks", "1")?.status).toBe("done");
            expect(result.current.getItem("tasks", "7")?.status).toBe("done");
            expect(result.current.dataByCategory.tasks).toBeNull();
        });

        it("also patches matching items in filtered caches (by _id)", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const key = result.current.buildCacheKey("tasks", {
                status: "active",
            });
            act(() =>
                result.current.setFilteredData(key, [
                    makeTask("1", { status: "active" }),
                ]),
            );
            act(() =>
                result.current.updateFrontData(
                    "tasks",
                    "1",
                    { priority: "high" },
                    false,
                ),
            );
            expect(
                result.current.getFilteredData(key)?.[0]?.priority,
            ).toBe("high");
        });

        it("returns a new array reference even when item is not present (triggers watchers)", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const list = [makeTask("99")];
            act(() => result.current.setCategoryData("tasks", list));
            act(() =>
                result.current.updateFrontData(
                    "tasks",
                    "not-in-list",
                    { status: "done" },
                    false,
                ),
            );
            expect(result.current.dataByCategory.tasks).not.toBe(list);
            expect(result.current.dataByCategory.tasks).toHaveLength(1);
        });

        it("short-circuits when isError is true", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() => result.current.setCategoryData("tasks", [makeTask("1")]));
            const before = result.current.dataByCategory;
            act(() =>
                result.current.updateFrontData(
                    "tasks",
                    "1",
                    { status: "done" },
                    true,
                ),
            );
            expect(result.current.dataByCategory).toBe(before);
        });

        it("bumps cacheVersion on every non-error call", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const before = result.current.cacheVersion;
            act(() => result.current.setCategoryData("tasks", [makeTask("1")]));
            act(() =>
                result.current.updateFrontData(
                    "tasks",
                    "1",
                    { status: "done" },
                    false,
                ),
            );
            expect(result.current.cacheVersion).toBe(before + 1);
        });
    });

    describe("attachItemToFrontData", () => {
        it("prepends item to main cache", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() => result.current.setCategoryData("tasks", [makeTask("a")]));
            act(() =>
                result.current.attachItemToFrontData(
                    "tasks",
                    "b",
                    { title: "b" },
                    false,
                ),
            );
            expect(result.current.dataByCategory.tasks?.[0]?._id).toBe("b");
            expect(result.current.dataByCategory.tasks?.[1]?._id).toBe("a");
        });

        it("clears every filtered cache entry for the category", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const k1 = result.current.buildCacheKey("tasks", {
                status: "active",
            });
            const k2 = result.current.buildCacheKey("tasks", {
                status: "archived",
            });
            const other = result.current.buildCacheKey("projects", null);
            act(() => {
                result.current.setFilteredData(k1, [makeTask("a")]);
                result.current.setFilteredData(k2, [makeTask("b")]);
                result.current.setFilteredData(other, [{ _id: "p1" }]);
            });
            act(() =>
                result.current.attachItemToFrontData(
                    "tasks",
                    "new",
                    { title: "new" },
                    false,
                ),
            );
            expect(result.current.hasFilteredData(k1)).toBe(false);
            expect(result.current.hasFilteredData(k2)).toBe(false);
            expect(result.current.hasFilteredData(other)).toBe(true);
        });

        it("short-circuits when isError is true", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() => result.current.setCategoryData("tasks", [makeTask("a")]));
            const before = result.current.dataByCategory;
            act(() =>
                result.current.attachItemToFrontData(
                    "tasks",
                    "new",
                    {},
                    true,
                ),
            );
            expect(result.current.dataByCategory).toBe(before);
        });
    });

    describe("removeItemFromFrontData", () => {
        it("removes the item from main cache", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() =>
                result.current.setCategoryData("tasks", [
                    makeTask("1"),
                    makeTask("2"),
                ]),
            );
            act(() => result.current.removeItemFromFrontData("tasks", "1", false));
            expect(result.current.dataByCategory.tasks).toHaveLength(1);
            expect(result.current.dataByCategory.tasks?.[0]?._id).toBe("2");
        });

        it("removes the item from every filtered cache where it appears", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const key = result.current.buildCacheKey("tasks", {
                status: "active",
            });
            act(() =>
                result.current.setFilteredData(key, [
                    makeTask("1"),
                    makeTask("2"),
                ]),
            );
            act(() => result.current.removeItemFromFrontData("tasks", "1", false));
            expect(result.current.getFilteredData(key)).toHaveLength(1);
            expect(result.current.getFilteredData(key)?.[0]?._id).toBe("2");
        });

        it("short-circuits when isError is true", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() => result.current.setCategoryData("tasks", [makeTask("1")]));
            const before = result.current.dataByCategory;
            act(() =>
                result.current.removeItemFromFrontData("tasks", "1", true),
            );
            expect(result.current.dataByCategory).toBe(before);
        });
    });

    describe("clearCategoryCache", () => {
        it("returns the list of cleared filtered-cache keys", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const k1 = result.current.buildCacheKey("tasks", {
                status: "active",
            });
            const k2 = result.current.buildCacheKey("tasks", null, "assigned");
            act(() => {
                result.current.setFilteredData(k1, [makeTask("a")]);
                result.current.setFilteredData(k2, [makeTask("b")]);
            });
            let cleared: string[] = [];
            act(() => {
                cleared = result.current.clearCategoryCache("tasks");
            });
            expect(new Set(cleared)).toEqual(new Set([k1, k2]));
        });

        it("nulls out the main cache for the category and leaves siblings alone", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() => {
                result.current.setCategoryData("tasks", [makeTask("1")]);
                result.current.setCategoryData("projects", [{ _id: "p1" }]);
            });
            act(() => {
                result.current.clearCategoryCache("tasks");
            });
            expect(result.current.dataByCategory.tasks).toBeNull();
            expect(result.current.dataByCategory.projects).toHaveLength(1);
        });

        it("bumps cacheVersion", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() => result.current.setCategoryData("tasks", [makeTask("1")]));
            const before = result.current.cacheVersion;
            act(() => {
                result.current.clearCategoryCache("tasks");
            });
            expect(result.current.cacheVersion).toBeGreaterThan(before);
        });
    });

    describe("updateFilteredCachesForItem", () => {
        it("patches the item in every category-matching filtered entry where it appears", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const k1 = result.current.buildCacheKey("tasks", {
                status: "active",
            });
            const k2 = result.current.buildCacheKey("tasks", null, "assigned");
            act(() => {
                result.current.setFilteredData(k1, [
                    makeTask("1", { priority: "low" }),
                ]);
                result.current.setFilteredData(k2, [
                    makeTask("1", { priority: "low" }),
                ]);
            });
            act(() =>
                result.current.updateFilteredCachesForItem("tasks", "1", {
                    priority: "high",
                }),
            );
            expect(result.current.getFilteredData(k1)?.[0]?.priority).toBe("high");
            expect(result.current.getFilteredData(k2)?.[0]?.priority).toBe("high");
        });

        it("is a no-op for caches that do not contain the item", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const key = result.current.buildCacheKey("tasks", {
                status: "active",
            });
            const original = [makeTask("99")];
            act(() => result.current.setFilteredData(key, original));
            act(() =>
                result.current.updateFilteredCachesForItem("tasks", "1", {
                    priority: "high",
                }),
            );
            // Array reference unchanged when no update applied
            expect(result.current.getFilteredData(key)).toBe(original);
        });

        it("does not touch filtered entries for other categories", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const projectKey = result.current.buildCacheKey("projects", null);
            const sameId = [{ _id: "1", title: "p1" }];
            act(() => result.current.setFilteredData(projectKey, sameId));
            act(() =>
                result.current.updateFilteredCachesForItem("tasks", "1", {
                    title: "nope",
                }),
            );
            expect(result.current.getFilteredData(projectKey)).toBe(sameId);
        });
    });

    describe("resetOnScopeChange", () => {
        it("clears every filtered cache entry", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const key = result.current.buildCacheKey("tasks", {
                status: "active",
            });
            act(() => result.current.setFilteredData(key, [makeTask("1")]));
            act(() => result.current.resetOnScopeChange(["users"]));
            expect(result.current.hasFilteredData(key)).toBe(false);
        });

        it("nulls non-preserved categories and keeps preserved ones intact", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() => {
                result.current.setCategoryData("tasks", [makeTask("1")]);
                result.current.setCategoryData("users", [{ _id: "u1" }]);
            });
            act(() => result.current.resetOnScopeChange(["users"]));
            expect(result.current.dataByCategory.tasks).toBeNull();
            expect(result.current.dataByCategory.users).toHaveLength(1);
        });

        it("updates dataByCategoryRef synchronously with the new state", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() => result.current.setCategoryData("tasks", [makeTask("1")]));
            act(() => result.current.resetOnScopeChange(["users"]));
            expect(result.current.dataByCategoryRef.current.tasks).toBeNull();
        });
    });

    describe("incrementCacheVersion", () => {
        it("monotonically increases", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const before = result.current.cacheVersion;
            act(() => result.current.incrementCacheVersion());
            act(() => result.current.incrementCacheVersion());
            expect(result.current.cacheVersion).toBe(before + 2);
        });
    });

    describe("item index", () => {
        it("putItems indexes a single item by _id", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const task = makeTask("1");
            act(() => result.current.putItems("tasks", [task]));
            expect(result.current.getItem("tasks", "1")).toBe(task);
        });

        it("putItems also indexes seqId when truthy", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const task = makeTask("abc", { seqId: "42" });
            act(() => result.current.putItems("tasks", [task]));
            expect(result.current.getItem("tasks", "abc")).toBe(task);
            expect(result.current.getItem("tasks", "42")).toBe(task);
        });

        it("putItems skips empty-string seqId", () => {
            const warnSpy = vi
                .spyOn(console, "warn")
                .mockImplementation(() => {});
            try {
                const { result } = renderHook(() =>
                    useCacheManager(CATEGORIES, "t1"),
                );
                const first = makeTask("abc", { seqId: "" });
                const second = makeTask("xyz", { seqId: "" });
                act(() => result.current.putItems("tasks", [first, second]));
                expect(result.current.getItem("tasks", "abc")).toBe(first);
                expect(result.current.getItem("tasks", "xyz")).toBe(second);
                // Empty-string identifier is rejected by the guard in getItem.
                expect(result.current.getItem("tasks", "")).toBeUndefined();
                // Two items sharing seqId "" must NOT trigger a collision
                // warning — neither should occupy a seqId slot at all.
                expect(warnSpy).not.toHaveBeenCalled();
            } finally {
                warnSpy.mockRestore();
            }
        });

        it("putItems skips items without _id", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            expect(() =>
                act(() =>
                    result.current.putItems("tasks", [
                        { title: "no id" },
                    ]),
                ),
            ).not.toThrow();
            // No entry was created, so no identifier lookup returns a value.
            expect(result.current.getItem("tasks", "no id")).toBeUndefined();
        });

        it("putItems handles empty / non-array input safely", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            expect(() => {
                act(() => result.current.putItems("tasks", []));
                act(() => result.current.putItems("tasks", null));
                act(() => result.current.putItems("", [makeTask("1")]));
            }).not.toThrow();
            expect(result.current.getItem("tasks", "1")).toBeUndefined();
        });

        it("getItem tries _id before seqId on overlapping identifiers", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            // Item A: _id "1" (no seqId).
            // Item B: _id "other", seqId "1".
            const itemA = makeTask("1");
            const itemB = makeTask("other", { seqId: "1" });
            act(() => result.current.putItems("tasks", [itemA, itemB]));
            // Lookup by "1" returns itemA because the _id key is tried first.
            expect(result.current.getItem("tasks", "1")).toBe(itemA);
            // Lookup by "other" still returns itemB via its _id.
            expect(result.current.getItem("tasks", "other")).toBe(itemB);
        });

        it("both keys point to the same reference", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const task = makeTask("abc", { seqId: "42" });
            act(() => result.current.putItems("tasks", [task]));
            expect(result.current.getItem("tasks", "abc")).toBe(
                result.current.getItem("tasks", "42"),
            );
        });

        it("re-indexing the same _id with a fresh object does not warn", () => {
            const warnSpy = vi
                .spyOn(console, "warn")
                .mockImplementation(() => {});
            try {
                const { result } = renderHook(() =>
                    useCacheManager(CATEGORIES, "t1"),
                );
                const first = makeTask("abc", { seqId: "42" });
                const second = makeTask("abc", { seqId: "42", title: "updated" });
                act(() => result.current.putItems("tasks", [first]));
                act(() => result.current.putItems("tasks", [second]));
                // Same logical item (same _id) re-written with a new object
                // reference must not be treated as a seqId collision.
                expect(warnSpy).not.toHaveBeenCalled();
                expect(result.current.getItem("tasks", "42")).toBe(second);
            } finally {
                warnSpy.mockRestore();
            }
        });

        it("warns only on a genuine seqId collision (different _id)", () => {
            const warnSpy = vi
                .spyOn(console, "warn")
                .mockImplementation(() => {});
            try {
                const { result } = renderHook(() =>
                    useCacheManager(CATEGORIES, "t1"),
                );
                const first = makeTask("abc", { seqId: "42" });
                const second = makeTask("xyz", { seqId: "42" });
                act(() => result.current.putItems("tasks", [first]));
                act(() => result.current.putItems("tasks", [second]));
                expect(warnSpy).toHaveBeenCalledTimes(1);
                expect(warnSpy.mock.calls[0]![0]).toMatch(
                    /seqId collision.*"abc".*"xyz".*"42"/,
                );
                // Last-write-wins — seqId slot now points at `second`.
                expect(result.current.getItem("tasks", "42")).toBe(second);
            } finally {
                warnSpy.mockRestore();
            }
        });

        it("namespaces entries by category", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const taskOne = makeTask("1");
            const projectOne = { _id: "1", title: "project one" };
            act(() => result.current.putItems("tasks", [taskOne]));
            act(() => result.current.putItems("projects", [projectOne]));
            expect(result.current.getItem("tasks", "1")).toBe(taskOne);
            expect(result.current.getItem("projects", "1")).toBe(projectOne);
            expect(result.current.getItem("tasks", "1")).not.toBe(
                result.current.getItem("projects", "1"),
            );
        });

        it("updateFrontData re-indexes the merged item", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const task = makeTask("1", { status: "active" });
            act(() => result.current.setCategoryData("tasks", [task]));
            act(() => result.current.putItems("tasks", [task]));
            act(() =>
                result.current.updateFrontData(
                    "tasks",
                    "1",
                    { status: "done" },
                    false,
                ),
            );
            expect(result.current.getItem("tasks", "1")?.status).toBe("done");
        });

        it("updateFrontData drops the old seqId slot when seqId changes", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const task = makeTask("1", { seqId: "A" });
            act(() => result.current.setCategoryData("tasks", [task]));
            act(() => result.current.putItems("tasks", [task]));
            act(() =>
                result.current.updateFrontData(
                    "tasks",
                    "1",
                    { seqId: "B" },
                    false,
                ),
            );
            expect(result.current.getItem("tasks", "A")).toBeUndefined();
            const byNewSeq = result.current.getItem("tasks", "B");
            expect(byNewSeq).toBeDefined();
            expect(byNewSeq?.seqId).toBe("B");
            expect(byNewSeq?._id).toBe("1");
        });

        it("updateFrontData is a no-op when isError is true", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const task = makeTask("1", { status: "active" });
            act(() => result.current.setCategoryData("tasks", [task]));
            act(() => result.current.putItems("tasks", [task]));
            const before = result.current.getItem("tasks", "1");
            act(() =>
                result.current.updateFrontData(
                    "tasks",
                    "1",
                    { status: "done" },
                    true,
                ),
            );
            expect(result.current.getItem("tasks", "1")).toBe(before);
        });

        it("attachItemToFrontData indexes the new item by both _id and seqId", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            act(() =>
                result.current.attachItemToFrontData(
                    "tasks",
                    "abc",
                    { title: "new", seqId: "42" },
                    false,
                ),
            );
            const byId = result.current.getItem("tasks", "abc");
            const bySeq = result.current.getItem("tasks", "42");
            expect(byId).toBeDefined();
            expect(byId).toBe(bySeq);
            expect(byId?._id).toBe("abc");
        });

        it("removeItemFromFrontData removes both _id and seqId entries", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const task = makeTask("1", { seqId: "42" });
            act(() => result.current.setCategoryData("tasks", [task]));
            act(() => result.current.putItems("tasks", [task]));
            act(() =>
                result.current.removeItemFromFrontData("tasks", "1", false),
            );
            expect(result.current.getItem("tasks", "1")).toBeUndefined();
            expect(result.current.getItem("tasks", "42")).toBeUndefined();
        });

        it("removeItemFromFrontData is a no-op when isError is true", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const task = makeTask("1", { seqId: "42" });
            act(() => result.current.setCategoryData("tasks", [task]));
            act(() => result.current.putItems("tasks", [task]));
            act(() =>
                result.current.removeItemFromFrontData("tasks", "1", true),
            );
            expect(result.current.getItem("tasks", "1")).toBe(task);
            expect(result.current.getItem("tasks", "42")).toBe(task);
        });

        it("clearCategoryCache removes only the target category's entries", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const task = makeTask("1", { seqId: "42" });
            const project = { _id: "p1", title: "project", seqId: "99" };
            act(() => result.current.putItems("tasks", [task]));
            act(() => result.current.putItems("projects", [project]));
            act(() => {
                result.current.clearCategoryCache("tasks");
            });
            expect(result.current.getItem("tasks", "1")).toBeUndefined();
            expect(result.current.getItem("tasks", "42")).toBeUndefined();
            expect(result.current.getItem("projects", "p1")).toBe(project);
            expect(result.current.getItem("projects", "99")).toBe(project);
        });

        it("resetOnScopeChange nukes the entire index regardless of preserved", () => {
            const { result } = renderHook(() =>
                useCacheManager(CATEGORIES, "t1"),
            );
            const task = makeTask("1", { seqId: "42" });
            act(() => result.current.setCategoryData("tasks", [task]));
            act(() => result.current.putItems("tasks", [task]));
            act(() => result.current.resetOnScopeChange(["tasks"]));
            // `dataByCategory.tasks` is preserved by the `preserved`
            // argument but the item index is always nuked — the first
            // read will miss and fall through to the slice path until a
            // fetcher write re-indexes.
            expect(result.current.dataByCategory.tasks).toHaveLength(1);
            expect(result.current.getItem("tasks", "1")).toBeUndefined();
            expect(result.current.getItem("tasks", "42")).toBeUndefined();
        });
    });
});
