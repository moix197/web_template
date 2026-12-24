import { MongoError } from "mongodb";

const MAX_ATTEMPTS = 8;

/** Doubles up to about a second; random, so that the losers do not meet again. */
const conflictDelayMs = (attempt: number) => Math.min(1000, 25 * 2 ** attempt) * (0.5 + Math.random() / 2);

/** Also inside another error: `addItemsWithTransaction` passes the driver's error on as the `cause`. */
function isWriteConflict(error: unknown): boolean {
    if (error instanceof MongoError) return error.hasErrorLabel("TransientTransactionError");
    return error instanceof Error && error.cause !== undefined && isWriteConflict(error.cause);
}

/**
 * MongoDB aborts a transaction that meets another one on the same record. Nothing
 * was written then, so `run` is simply run again: it must read what it depends on
 * itself, and do nothing outside its transaction before the commit.
 */
export async function retryOnWriteConflict<T>(run: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await run();
        } catch (error) {
            if (attempt >= MAX_ATTEMPTS || !isWriteConflict(error)) throw error;
            await new Promise((resolve) => setTimeout(resolve, conflictDelayMs(attempt)));
        }
    }
}
