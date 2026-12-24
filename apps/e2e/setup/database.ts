import { randomUUID } from "node:crypto";
import { setupTestDb, teardownTestDb } from "@moix197/test-utils/db";
import mongoose from "mongoose";

const NAME = "e2e";
const MARKER = "e2e_created_by_test_run";

/** Where the database is, and the mark that proves this run made it. */
export interface DatabaseAddress {
    uri: string;
    name: string;
    runId: string;
}

export interface TestDatabase extends DatabaseAddress {
    port: number;
    stop: () => Promise<void>;
}

/** Starts a new, empty database server and marks its database as ours. */
export async function createDatabase(): Promise<TestDatabase> {
    const handle = await setupTestDb({ transactions: true });
    const runId = randomUUID();
    await handle.connection.useDb(NAME).collection(MARKER).insertOne({ runId });
    return { uri: handle.uri, name: NAME, runId, port: Number(new URL(handle.uri).port), stop: () => teardownTestDb(handle) };
}

/** Opens the database, or throws unless it is on this computer and this run made it. */
export async function openOwnDatabase({ uri, name, runId }: DatabaseAddress): Promise<mongoose.Connection> {
    if (new URL(uri).hostname !== "127.0.0.1") throw new Error("The browser tests only use a database on this computer");
    const connection = await mongoose.createConnection(uri, { dbName: name }).asPromise();
    const marker = await connection.collection(MARKER).findOne({ runId });
    if (marker) return connection;
    await connection.close();
    throw new Error(`The browser tests did not create the database "${name}" and will not use it`);
}
