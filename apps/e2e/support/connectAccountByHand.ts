import mongoose from "mongoose";
import { openOwnDatabase, type DatabaseAddress } from "../setup/database";
import { readSetting } from "./settings";

/**
 * The only test code that writes to the database: marks a payment account as
 * connected, which no workspace can do in the app (see the known failure in
 * `tests/core/payments.spec.ts`). Delete it once one can.
 */
export async function connectAccountByHand(id: string): Promise<void> {
    const database = await openOwnDatabase(JSON.parse(readSetting("E2E_DATABASE")) as DatabaseAddress);
    try {
        const changed = await database.collection("merchantaccounts").updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { status: "connected" } });
        if (changed.matchedCount !== 1) throw new Error(`There is no payment account ${id}`);
    } finally {
        await database.close();
    }
}
