import { vi, type Mock } from "vitest";
import type {
    getDataFromDb,
    addItemToDb,
    updateItemFromDb,
    deleteItemFromDb,
} from "@moix197/db/server";

/**
 * A mocked wrapper around a real DB function. The generic tracks the
 * source function's signature so TypeScript surfaces signature drift the
 * moment `packages/db/server/crud.ts` changes.
 */
export type DbMock<T extends (...args: any[]) => any> = Mock<T>;

/**
 * Typed bundle of mocked `@moix197/db/server` functions. Pass this to
 * the function under test in place of the real CRUD functions using the
 * platform's DI pattern.
 */
export interface DbMocks {
    getDataFromDb: DbMock<typeof getDataFromDb>;
    addItemToDb: DbMock<typeof addItemToDb>;
    updateItemFromDb: DbMock<typeof updateItemFromDb>;
    deleteItemFromDb: DbMock<typeof deleteItemFromDb>;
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
 * Every current test file in the repo that uses the DI mock pattern
 * hand-rolls these four `vi.fn()` calls and has to keep their signatures
 * in sync with `crud.ts` manually. This helper removes that boilerplate
 * and makes the link to the real signatures explicit via `import type`.
 *
 * @example
 *   const mocks = makeDbMocks({ getDataFromDb: existingInvoice });
 *   await myHandler({ db: mocks, ...args });
 *   expect(mocks.addItemToDb).not.toHaveBeenCalled();
 */
export function makeDbMocks(defaults: MakeDbMocksDefaults = {}): DbMocks {
    const mocks: DbMocks = {
        getDataFromDb: vi.fn<typeof getDataFromDb>(),
        addItemToDb: vi.fn<typeof addItemToDb>(),
        updateItemFromDb: vi.fn<typeof updateItemFromDb>(),
        deleteItemFromDb: vi.fn<typeof deleteItemFromDb>(),
    };

    // `mockResolvedValue` is typed against the mock's own return type
    // which in turn is derived from the real function's Promise<...>
    // return. The `unknown` cast on the incoming default is intentional —
    // callers are free to pass any domain shape as a stand-in.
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
