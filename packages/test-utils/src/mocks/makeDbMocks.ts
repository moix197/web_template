import { vi, type Mock } from "vitest";

/**
 * Structural signature for a CRUD function. Kept local so test-utils
 * has no dependency on `@moix197/db`. Signature drift is caught at
 * the consumer's call site where the real function is passed, not here.
 */
type CrudFn = {
    // Method syntax keeps parameter bivariance so the mock is assignable to
    // any concrete CRUD signature; `Promise<never>` is assignable to any result.
    bivarianceHack(...args: unknown[]): Promise<never>;
}["bivarianceHack"];

/** A mocked CRUD function. */
export type DbMock = Mock<CrudFn>;

/**
 * Typed bundle of mocked CRUD functions. Pass this to the function
 * under test in place of the real CRUD functions using the platform's
 * DI pattern.
 */
export interface DbMocks {
    getDataFromDb: DbMock;
    addItemToDb: DbMock;
    updateItemFromDb: DbMock;
    deleteItemFromDb: DbMock;
}

/**
 * Optional default resolved values for each mock. Only keys you specify
 * get wired up — the rest default to `vi.fn()` with no return. Use this
 * for the common case where a test only cares about one or two of the
 * CRUD paths.
 */
export interface MakeDbMocksDefaults {
    getDataFromDb?: unknown;
    addItemToDb?: unknown;
    updateItemFromDb?: unknown;
    deleteItemFromDb?: unknown;
}

/**
 * Build a fresh bundle of mocked DB functions for a single test case.
 *
 * @example
 *   const mocks = makeDbMocks({ getDataFromDb: existingRecord });
 *   await myHandler({ db: mocks, ...args });
 *   expect(mocks.addItemToDb).not.toHaveBeenCalled();
 */
export function makeDbMocks(defaults: MakeDbMocksDefaults = {}): DbMocks {
    const mocks: DbMocks = {
        getDataFromDb: vi.fn(),
        addItemToDb: vi.fn(),
        updateItemFromDb: vi.fn(),
        deleteItemFromDb: vi.fn(),
    };

    if (defaults.getDataFromDb !== undefined) {
        mocks.getDataFromDb.mockResolvedValue(defaults.getDataFromDb as never);
    }
    if (defaults.addItemToDb !== undefined) {
        mocks.addItemToDb.mockResolvedValue(defaults.addItemToDb as never);
    }
    if (defaults.updateItemFromDb !== undefined) {
        mocks.updateItemFromDb.mockResolvedValue(
            defaults.updateItemFromDb as never,
        );
    }
    if (defaults.deleteItemFromDb !== undefined) {
        mocks.deleteItemFromDb.mockResolvedValue(
            defaults.deleteItemFromDb as never,
        );
    }

    return mocks;
}

/**
 * Reset call history and implementations on every mock in the bundle.
 * Use inside `beforeEach` when a `describe` block shares a single
 * `makeDbMocks()` bundle across cases.
 */
export function resetDbMocks(mocks: DbMocks): void {
    mocks.getDataFromDb.mockReset();
    mocks.addItemToDb.mockReset();
    mocks.updateItemFromDb.mockReset();
    mocks.deleteItemFromDb.mockReset();
}
