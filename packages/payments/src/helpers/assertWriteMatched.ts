/**
 * `updateItemFromDb` resolves with Mongo's UpdateResult, so an update whose
 * filter (id + tenant) matched nothing is silent. Use after a plain write of a
 * document that was just read, where the caller assumes the write landed.
 * Never use it on a compare-and-set write, where zero matches is an outcome.
 */
export function assertWriteMatched(result: unknown, what: string): void {
    const matched = (result as { matchedCount?: unknown } | null | undefined)?.matchedCount;
    if (typeof matched === "number" && matched === 0) {
        throw new Error(`[payments] ${what} update matched no document`);
    }
}
