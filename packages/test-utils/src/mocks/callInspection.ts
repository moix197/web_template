import { expect, type Mock } from "vitest";

/**
 * Returns the argument at `argIndex` from the most recent call to `mock`.
 *
 * Wraps the idiomatic `mock.mock.calls[mock.mock.calls.length - 1][argIndex]`
 * pattern so tests don't bake that shape into every assertion. Throws
 * with a clear message if the mock has never been called — failing early
 * beats cryptic `undefined`-shaped assertions later.
 *
 * @example
 *   const payload = getLastCallArg<{ category: string }>(mocks.addItemToDb);
 *   expect(payload.category).toBe("invoices");
 */
export function getLastCallArg<T = unknown>(
    mock: Mock,
    argIndex = 0,
): T {
    const { calls } = mock.mock;
    if (calls.length === 0) {
        throw new Error(
            "getLastCallArg: mock has not been called yet. " +
                "Did you forget to await the function under test?",
        );
    }
    return calls[calls.length - 1][argIndex] as T;
}

/**
 * Thin wrapper around `expect(mock).toHaveBeenCalledWith(...)` that reads
 * more naturally inside test bodies and makes the intent ("this mock was
 * called with these arguments") explicit.
 *
 * Accepts any matcher the underlying Vitest assertion accepts, including
 * `expect.objectContaining`, `expect.any`, etc.
 *
 * @example
 *   expectCalledWith(
 *       mocks.addItemToDb,
 *       expect.objectContaining({ category: "invoices" }),
 *   );
 */
export function expectCalledWith(mock: Mock, ...matchers: unknown[]): void {
    expect(mock).toHaveBeenCalledWith(...matchers);
}
