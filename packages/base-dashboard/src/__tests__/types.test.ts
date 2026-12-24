import { describe, it, expect, expectTypeOf } from "vitest";
import type {
    CategoryStatus,
    StatusAction,
} from "../types/status.types";
import type {
    DashboardContextValue,
    FetchResult,
    DashboardConfig,
    DashboardProps,
    CacheKey,
    ParentContext,
} from "../types/dashboard.types";

import { makeClientConfig } from "./testConfigs";

describe("CategoryStatus", () => {
    it("covers all phases in exhaustive switch", () => {
        const phases: CategoryStatus["phase"][] = [
            "idle",
            "loading",
            "success",
            "error",
            "invalidated",
        ];
        expect(phases).toHaveLength(5);
    });

    it("loading phase carries reqId and startedAt", () => {
        const s: CategoryStatus = {
            phase: "loading",
            startedAt: 1,
            reqId: "r1",
        };
        expect(s.phase).toBe("loading");
        expectTypeOf(s).toMatchTypeOf<CategoryStatus>();
    });
});

describe("StatusAction", () => {
    it("covers all action types", () => {
        const types: StatusAction["type"][] = [
            "FETCH_START",
            "FETCH_SUCCESS",
            "FETCH_ERROR",
            "INVALIDATE",
            "SCOPE_RESET",
        ];
        expect(types).toHaveLength(5);
    });
});

describe("DashboardContextValue", () => {
    it("can be assigned a minimal-shape literal preserving the snapshot", () => {
        const value: DashboardContextValue = {
            system: {},
            config: {},
            isLoading: false,
            cacheVersion: 0,
            activeTenantId: null,
            activeUserTenant: null,
            activeTenant: null,
            getAllItems: async () => undefined,
            getSystemItems: async () => undefined,
            getAssignedItems: async () => undefined,
            getCachedData: () => null,
            getItem: () => undefined,
            updateFrontData: () => undefined,
            attachItemToFrontData: () => undefined,
            removeItemFromFrontData: () => undefined,
            clearCategoryCache: () => undefined,
            getCategoryStatus: () => ({ phase: "idle" }),
            bulkFetch: async () => undefined,
            retryFailedLists: () => {},
            optimisticUpdate: () => {},
        };
        expect(value.isLoading).toBe(false);
        expect(value.system).toEqual({});
    });

    it("dynamic category index signature accepts arbitrary keys", () => {
        const value: DashboardContextValue = {
            system: {},
            config: {},
            isLoading: false,
            cacheVersion: 0,
            activeTenantId: null,
            activeUserTenant: null,
            activeTenant: null,
            getAllItems: async () => undefined,
            getSystemItems: async () => undefined,
            getAssignedItems: async () => undefined,
            getCachedData: () => null,
            getItem: () => undefined,
            updateFrontData: () => undefined,
            attachItemToFrontData: () => undefined,
            removeItemFromFrontData: () => undefined,
            clearCategoryCache: () => undefined,
            getCategoryStatus: () => ({ phase: "idle" }),
            bulkFetch: async () => undefined,
            retryFailedLists: () => {},
            optimisticUpdate: () => {},
            tasks: [{ _id: "t1" }],
            anyOtherCategory: null,
        };
        expect(Array.isArray(value.tasks)).toBe(true);
    });
});

describe("FetchResult", () => {
    it("accepts a typed payload with allowed metadata", () => {
        const result: FetchResult<{ id: string }[]> = {
            data: [{ id: "1" }],
            metadata: { allowed: true },
        };
        expect(result.metadata.allowed).toBe(true);
    });
});

describe("DashboardConfig / DashboardProps / CacheKey / ParentContext", () => {
    it("DashboardConfig accepts a categories array", () => {
        const cfg: DashboardConfig = {
            categories: [{ name: "tasks", config: makeClientConfig("tasks") }],
        };
        expect(cfg.categories).toHaveLength(1);
    });

    it("DashboardProps allows minimal children + config", () => {
        const props: DashboardProps = {
            children: null,
            config: { categories: [] },
        };
        expect(props.config.categories).toEqual([]);
    });

    it("CacheKey is a string alias", () => {
        const key: CacheKey = "tasks::tenant1::none";
        expectTypeOf(key).toBeString();
    });

    it("ParentContext is fully optional", () => {
        const empty: ParentContext = {};
        const populated: ParentContext = {
            parentCategory: "projects",
            parentItemId: "p1",
        };
        expect(empty).toEqual({});
        expect(populated.parentCategory).toBe("projects");
    });
});
