import { vi } from "vitest";
import type {
    DashboardContextValue,
    GetAllItemsFn,
    GetFilteredItemsFn,
    FrontDataWriteFn,
} from "../types/dashboard.types";
import type { CategoryStatus } from "../types/status.types";

/**
 * A complete `DashboardContextValue` whose callbacks are `vi.fn` mocks and
 * whose data is empty. `overrides` replace any key (including per-category
 * cache slots such as `tasks`).
 */
export function makeContextValue(
    overrides: Partial<DashboardContextValue> = {},
): DashboardContextValue {
    return {
        system: {},
        config: {},
        isLoading: false,
        cacheVersion: 0,
        activeTenantId: null,
        activeUserTenant: null,
        activeTenant: null,
        getAllItems: vi.fn<GetAllItemsFn>().mockResolvedValue({
            data: [],
            metadata: { allowed: true },
        }),
        getSystemItems: vi.fn<GetFilteredItemsFn>(),
        getAssignedItems: vi.fn<GetFilteredItemsFn>(),
        getCachedData: vi.fn<DashboardContextValue["getCachedData"]>(),
        getItem: vi.fn<DashboardContextValue["getItem"]>(),
        updateFrontData: vi.fn<FrontDataWriteFn>(),
        attachItemToFrontData: vi.fn<FrontDataWriteFn>(),
        removeItemFromFrontData: vi.fn<DashboardContextValue["removeItemFromFrontData"]>(),
        clearCategoryCache: vi.fn<DashboardContextValue["clearCategoryCache"]>(),
        getCategoryStatus: vi.fn(
            (_key: string): CategoryStatus => ({ phase: "idle" }),
        ),
        bulkFetch: vi.fn<DashboardContextValue["bulkFetch"]>(),
        retryFailedLists: vi.fn<DashboardContextValue["retryFailedLists"]>(),
        optimisticUpdate: vi.fn<DashboardContextValue["optimisticUpdate"]>(),
        ...overrides,
    };
}
