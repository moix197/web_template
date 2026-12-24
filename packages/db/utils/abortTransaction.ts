import type { ClientSession } from "mongoose";

/**
 * For the `catch` of a transaction. After a commit that failed there is nothing
 * left to abort and the driver throws: that must not hide the error of the
 * commit, which says whether the transaction can be tried again.
 */
export async function abortTransaction(session: ClientSession): Promise<void> {
    try {
        await session.abortTransaction();
    } catch (error) {
        console.warn("[db] nothing left to abort:", error instanceof Error ? error.message : error);
    }
}
